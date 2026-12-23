/** The editor node shared by the blocks that are not text. */
import { Node } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { closeHistory } from '@tiptap/pm/history';
import { TextSelection } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import type { Block } from '@/lib/posts/types';
import { parsePostContent } from '@/lib/posts/validate';

type Name = 'photo' | 'embed' | 'video' | 'products' | 'event';
type Attrs<N extends Name> = Extract<Block, { type: N }>['attrs'];

/** The stored settings of a block read back from HTML, if the store takes them. */
function readAttrs(name: Name, element: HTMLElement) {
  try {
    const attrs = JSON.parse(element.dataset.attrs ?? '');
    const parsed = parsePostContent({
      title: '',
      doc: { type: 'doc', content: [{ type: name, attrs }] },
      section: 'shop-news',
      event: false,
      featured: false,
      tags: [],
      summary: '',
      cover: null,
    });
    return parsed.ok ? attrs : false;
  } catch {
    return false;
  }
}

/**
 * A block the editor shows as a labelled box until it can draw it. Its settings
 * travel as they are, through cut, copy and paste too.
 */
export function box<N extends Name>(
  name: N,
  defaults: { [K in keyof Required<Attrs<N>>]: unknown },
  label: (attrs: Attrs<N>) => string
) {
  return Node.create({
    name,
    group: 'block',
    atom: true,

    addAttributes() {
      return Object.fromEntries(
        Object.entries(defaults).map(([key, value]) => [
          key,
          { default: value, rendered: false },
        ])
      );
    },

    parseHTML() {
      return [
        {
          tag: `div[data-post-block="${name}"]`,
          getAttrs: (element) => readAttrs(name, element),
        },
      ];
    },

    renderHTML({ node }) {
      return [
        'div',
        {
          class: 'post-editor-block',
          'data-post-block': name,
          'data-attrs': JSON.stringify(node.attrs),
        },
        label(node.attrs as Attrs<N>),
      ];
    },
  });
}

/**
 * Puts blocks where the writer is: in place of an empty line, otherwise after
 * the block the cursor is in. The cursor ends up on a line after them, so that
 * the next key does not replace one.
 */
export function insertBlocks(view: EditorView, nodes: PMNode[]): void {
  const { schema, selection, tr } = view.state;
  const { $from, $to } = selection;

  let at: number;
  if ($from.parent.isTextblock && !$from.parent.content.size) {
    at = $from.before();
    tr.replaceWith(at, $from.after(), nodes);
  } else {
    at = $to.depth ? $to.after(1) : $to.pos;
    tr.insert(at, nodes);
  }
  const after = nodes.reduce((end, node) => end + node.nodeSize, at);
  if (!tr.doc.resolve(after).nodeAfter?.isTextblock) {
    tr.insert(after, schema.nodes.paragraph.create());
  }
  tr.setSelection(TextSelection.create(tr.doc, after + 1));
  // Its own step for undo, apart from what was typed just before.
  view.dispatch(closeHistory(tr).scrollIntoView());
}

export const named = (kind: string, detail: string) =>
  detail ? `${kind}: ${detail}` : kind;
