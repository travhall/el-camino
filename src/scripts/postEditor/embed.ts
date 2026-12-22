/**
 * A video or social embed in the editor: a labelled card, never a live player,
 * and how a link becomes one.
 */
import { closeHistory } from '@tiptap/pm/history';
import { Plugin, TextSelection } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { buttonClasses } from '@/lib/admin/ui';
import {
  embedFrame,
  parseEmbedUrl,
  youtubeThumbnail,
  type Embed,
} from '@/lib/posts/embeds';
import { box, named } from './box';

/**
 * Puts an embed where the writer is: in place of an empty line, otherwise after
 * the block the cursor is in. The cursor ends up on a line after it, so that the
 * next key does not replace it.
 */
export function insertEmbed(view: EditorView, attrs: Embed): void {
  const { schema, selection, tr } = view.state;
  const { $from, $to } = selection;
  const node = schema.nodes.embed.create(attrs);

  let at: number;
  if ($from.parent.isTextblock && !$from.parent.content.size) {
    at = $from.before();
    tr.replaceWith(at, $from.after(), node);
  } else {
    at = $to.depth ? $to.after(1) : $to.pos;
    tr.insert(at, node);
  }
  const after = at + node.nodeSize;
  if (!tr.doc.resolve(after).nodeAfter?.isTextblock) {
    tr.insert(after, schema.nodes.paragraph.create());
  }
  tr.setSelection(TextSelection.create(tr.doc, after + 1));
  // Its own step for undo, apart from what was typed just before.
  view.dispatch(closeHistory(tr).scrollIntoView());
}

export const embed = box(
  'embed',
  { provider: null, id: null, hash: null },
  // Only for copying: the card below is what the writer sees.
  ({ provider, id }) => named(provider, id)
).extend({
  addNodeView() {
    return ({ node, editor, getPos }) => {
      const { provider, id, hash } = node.attrs;
      // `isEmbed` has passed for anything the store holds or a paste brought.
      const { title, href } = embedFrame({
        provider,
        id,
        hash: hash ?? undefined,
      });
      const make = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '') =>
        Object.assign(document.createElement(tag), { textContent: text });

      const dom = make('div');
      dom.className = 'post-editor-block';
      dom.dataset.embed = provider;
      if (provider === 'youtube') {
        const picture = make('img');
        picture.src = youtubeThumbnail(id);
        picture.alt = '';
        dom.append(picture);
      }
      const remove = make('button', 'Remove');
      remove.type = 'button';
      remove.className = buttonClasses({ variant: 'quiet-danger' });
      remove.setAttribute('aria-label', `Remove ${title}`);
      // Taking focus would close the phone's keyboard.
      remove.addEventListener('mousedown', (event) => event.preventDefault());
      remove.addEventListener('click', () => {
        const from = getPos()!;
        const tr = editor.state.tr.delete(from, from + node.nodeSize);
        editor.view.dispatch(closeHistory(tr));
      });
      dom.append(
        make('strong', title),
        make('span', href.replace('https://', '')),
        remove
      );

      return {
        dom,
        // The button's taps are its own, not a selection of the card.
        stopEvent: (event) => remove.contains(event.target as HTMLElement),
      };
    };
  },

  addProseMirrorPlugins() {
    const { editor } = this;
    return [
      new Plugin({
        props: {
          handlePaste: (view, event) => {
            const text = event.clipboardData?.getData('text/plain') ?? '';
            const found = parseEmbedUrl(text);
            if (!found) return false;

            const { selection } = view.state;
            // Over selected words the link goes on them.
            if (selection instanceof TextSelection && !selection.empty) {
              const link = text.trim();
              return editor.commands.setLink({
                href: /^https?:/i.test(link) ? link : `https://${link}`,
              });
            }
            const { parent } = selection.$from;
            if (!parent.isTextblock || parent.content.size) return false;
            insertEmbed(view, found);
            return true;
          },
        },
      }),
    ];
  },
});
