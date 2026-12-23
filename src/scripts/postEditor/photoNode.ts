/**
 * A photo in the editor: the picture with its alt text and caption, or, until it
 * has arrived, how it is getting on (uploadNode.ts).
 */
import type { Editor } from '@tiptap/core';
import { inputClasses } from '@/lib/admin/ui';
import { mediaPath } from '@/lib/posts/mediaPath';
import { box, named } from './box';
import type { Uploads, Waiting } from './photos';
import {
  countWaiting,
  fillUploads,
  insertUploads,
  make,
  onItsWayRule,
  uploadView,
} from './uploadNode';

/** As the store takes. */
const MAX_WORDS = 1000;

export const insertPhotos = (editor: Editor, uploads: string[]): void =>
  insertUploads(editor, 'photo', uploads);

export const fillPhotos = (editor: Editor, uploads: Uploads): void =>
  fillUploads(editor, 'photo', uploads);

export const waitingPhotos = (editor: Editor, uploads: Uploads): Waiting =>
  countWaiting(editor, 'photo', uploads);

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
      return [onItsWayRule('photo', uploads), ...(this.parent?.() ?? [])];
    },

    addNodeView() {
      const { editor } = this;
      return uploadView('photo', uploads, {
        arrived(node, pos) {
          const { mediaId, width, height } = node().attrs;
          const picture = make('img');
          picture.src = mediaPath(mediaId);
          picture.width = width;
          picture.height = height;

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
                editor.state.tr.setNodeAttribute(pos(), name, input.value)
              );
            });
            label.append(input);
            return label;
          }

          return [
            picture,
            field('alt', 'Describe the photo', "For people who can't see it"),
            field('caption', 'Caption', 'Optional'),
          ];
        },
        refresh(dom, node) {
          for (const input of dom.querySelectorAll('input')) {
            const value = node.attrs[input.name];
            if (input.value !== value) input.value = value;
          }
        },
        busy: (upload) =>
          upload.state === 'waiting'
            ? 'Waiting to upload…'
            : 'Uploading photo…',
      });
    },
  });
