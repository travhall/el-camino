/**
 * A photo in the editor: the picture with its alt text and caption, or, until it
 * has arrived, how it is getting on. A photo with no `mediaId` is never saved
 * (see toDoc), so `upload` names it for as long as the page is open.
 */
import type { Editor } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import {
  buttonClasses,
  inputClasses,
  type ButtonVariant,
} from '@/lib/admin/ui';
import { mediaPath } from '@/lib/posts/mediaPath';
import { box, insertBlocks, named } from './box';
import type { Uploads, Waiting } from './photos';

/** As the store takes. */
const MAX_WORDS = 1000;

const make = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '') =>
  Object.assign(document.createElement(tag), { textContent: text });

function button(
  text: string,
  run: () => void,
  variant: ButtonVariant = 'secondary'
) {
  const made = make('button', text);
  made.type = 'button';
  made.className = buttonClasses({ variant });
  // Taking focus would close the phone's keyboard.
  made.addEventListener('mousedown', (event) => event.preventDefault());
  made.addEventListener('click', run);
  return made;
}

export function insertPhotos(editor: Editor, uploads: string[]): void {
  const { nodes } = editor.state.schema;
  insertBlocks(
    editor.view,
    uploads.map((upload) => nodes.photo.create({ upload }))
  );
}

/** Puts each photo that has arrived in its place. */
export function fillPhotos(editor: Editor, uploads: Uploads): void {
  const tr = editor.state.tr;
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name !== 'photo' || !node.attrs.upload) return;
    const result = uploads.get(node.attrs.upload)?.result;
    if (!result) return;
    for (const [name, value] of Object.entries({ ...result, upload: null })) {
      tr.setNodeAttribute(pos, name, value);
    }
  });
  // Not a step to undo: undoing would leave a placeholder behind.
  if (tr.docChanged) editor.view.dispatch(tr.setMeta('addToHistory', false));
}

/** The photos in the text that have not arrived. */
export function waitingPhotos(editor: Editor, uploads: Uploads): Waiting {
  const waiting = { busy: 0, failed: 0 };
  editor.state.doc.descendants((node) => {
    if (node.type.name !== 'photo' || node.attrs.mediaId) return;
    const state = uploads.get(node.attrs.upload)?.state ?? 'failed';
    waiting[state === 'failed' ? 'failed' : 'busy']++;
  });
  return waiting;
}

export const photo = (uploads: Uploads) =>
  box(
    'photo',
    { mediaId: null, width: null, height: null, alt: '', caption: '' },
    // Only for copying: the card below is what the writer sees.
    ({ caption, alt }) => named('Photo', caption || alt)
  ).extend({
    addAttributes() {
      return {
        ...this.parent?.(),
        upload: { default: null, rendered: false },
      };
    },

    parseHTML() {
      // Cut and pasted while still on its way.
      const onItsWay = (element: HTMLElement) => {
        try {
          const attrs = JSON.parse(element.dataset.attrs ?? '');
          return uploads.get(attrs.upload) ? attrs : false;
        } catch {
          return false;
        }
      };
      return [
        { tag: 'div[data-post-block="photo"]', getAttrs: onItsWay },
        ...(this.parent?.() ?? []),
      ];
    },

    addNodeView() {
      return ({ node: first, editor, getPos }) => {
        let node = first;
        let drawn = '';
        const dom = make('div');
        dom.className = 'post-editor-block';
        dom.dataset.photo = '';

        function remove() {
          const made = button(
            'Remove',
            () => {
              const { upload } = node.attrs;
              const from = getPos()!;
              const tr = editor.state.tr.delete(from, from + node.nodeSize);
              editor.view.dispatch(closeHistory(tr));
              // Only here: a cut photo may be pasted back.
              uploads.cancel(upload);
            },
            'quiet-danger'
          );
          made.setAttribute('aria-label', 'Remove photo');
          return made;
        }

        function field(name: 'alt' | 'caption', words: string, hint: string) {
          const label = make('label', words);
          const input = make('input');
          input.type = 'text';
          input.name = name;
          input.maxLength = MAX_WORDS;
          input.placeholder = hint;
          input.autocomplete = 'off';
          // Under 16px an iPhone zooms in.
          input.className = `${inputClasses()} text-base!`;
          input.addEventListener('input', () => {
            editor.view.dispatch(
              editor.state.tr.setNodeAttribute(getPos()!, name, input.value)
            );
          });
          label.append(input);
          return label;
        }

        function arrived() {
          const picture = make('img');
          picture.src = mediaPath(node.attrs.mediaId);
          picture.width = node.attrs.width;
          picture.height = node.attrs.height;
          dom.replaceChildren(
            picture,
            field('alt', 'Alt text', 'What is in this photo?'),
            field('caption', 'Caption', 'Optional'),
            remove()
          );
        }

        function failed() {
          const error = uploads.get(node.attrs.upload)?.error;
          const why = make(
            'p',
            error?.message ?? 'This photo is not here any more. Remove it.'
          );
          why.setAttribute('role', 'alert');
          const actions = make('div');
          if (error?.reason === 'signed-out') {
            const signIn = make('a', 'Sign in');
            signIn.href = '/admin/login?from=/admin';
            signIn.target = '_blank';
            signIn.rel = 'noopener';
            signIn.className = buttonClasses();
            actions.append(signIn);
          }
          // The same file would be no more readable the second time.
          if (error && error.reason !== 'unreadable') {
            actions.append(
              button('Try again', () => uploads.retry(node.attrs.upload))
            );
          }
          actions.append(remove());
          dom.replaceChildren(why, actions);
        }

        function onItsWay() {
          const words = make('p');
          words.setAttribute('role', 'status');
          const progress = make('progress');
          progress.max = 1;
          progress.setAttribute('aria-label', 'Uploading photo');
          dom.replaceChildren(words, progress, remove());
        }

        function draw() {
          const { mediaId, upload } = node.attrs;
          const found = uploads.get(upload);
          const phase = mediaId
            ? 'arrived'
            : !found || found.state === 'failed'
              ? 'failed'
              : 'onItsWay';
          // Built once for each, so that a field being typed in stays put. The
          // same view may be handed another photo.
          const key = phase === 'arrived' ? mediaId : phase;
          if (key !== drawn) {
            drawn = key;
            if (phase === 'arrived') arrived();
            else if (phase === 'failed') failed();
            else onItsWay();
          }
          if (phase === 'arrived') {
            for (const input of dom.querySelectorAll('input')) {
              const value = node.attrs[input.name];
              if (input.value !== value) input.value = value;
            }
          } else if (phase === 'onItsWay') {
            dom.querySelector('p')!.textContent =
              found!.state === 'waiting'
                ? 'Waiting to upload…'
                : 'Uploading photo…';
            dom.querySelector('progress')!.value = found!.progress;
          }
        }
        const stop = uploads.subscribe(draw);
        draw();

        return {
          dom,
          update(next) {
            if (next.type !== node.type) return false;
            node = next;
            draw();
            return true;
          },
          // What is typed or tapped in here is not the editor's to handle.
          stopEvent: (event) =>
            Boolean(
              (event.target as HTMLElement).closest?.('input, button, a')
            ),
          ignoreMutation: () => true,
          destroy: stop,
        };
      };
    },
  });
