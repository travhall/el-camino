/**
 * An uploaded clip in the editor: a labelled card, never a live player, or,
 * until it has arrived, how it is getting on (uploadNode.ts).
 */
import type { Editor } from '@tiptap/core';
import { box } from './box';
import type { Waiting } from './photos';
import {
  countWaiting,
  fillUploads,
  insertUploads,
  make,
  onItsWayRule,
  uploadView,
} from './uploadNode';
import type { VideoUploads } from './videoUpload';

export const insertVideo = (editor: Editor, upload: string): void =>
  insertUploads(editor, 'video', [upload]);

export const fillVideos = (editor: Editor, uploads: VideoUploads): void =>
  fillUploads(editor, 'video', uploads);

export const waitingVideos = (editor: Editor, uploads: VideoUploads): Waiting =>
  countWaiting(editor, 'video', uploads);

/** A cut clip is often pasted back: this long before its upload is stopped. */
const CUT_MS = 10_000;

/**
 * Stops the upload of a clip that has left the text by Backspace, select-all or
 * undo, none of which the card hears of. Unseen, it would go on using his data
 * and hold up the next one. Brought back later, it offers "Try again". Returns
 * a function that forgets the ones being timed.
 */
export function stopRemovedVideos(editor: Editor, uploads: VideoUploads) {
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  editor.on('update', () => {
    const inText = new Set<string>();
    editor.state.doc.descendants((node) => {
      if (node.type.name === 'video') inText.add(node.attrs.upload);
    });
    for (const id of uploads.onTheWay()) {
      if (inText.has(id)) {
        clearTimeout(timers.get(id));
        timers.delete(id);
      } else if (!timers.has(id)) {
        timers.set(
          id,
          setTimeout(() => {
            timers.delete(id);
            uploads.cancel(id);
          }, CUT_MS)
        );
      }
    }
  });
  return () => timers.forEach(clearTimeout);
}

export const video = (uploads: VideoUploads) =>
  box(
    'video',
    { publicId: null, width: null, height: null },
    // Only for copying: the card below is what the writer sees.
    () => 'Uploaded video'
  ).extend({
    addAttributes() {
      return {
        ...this.parent?.(),
        upload: { default: null, rendered: false },
      };
    },

    parseHTML() {
      return [onItsWayRule('video', uploads), ...(this.parent?.() ?? [])];
    },

    addNodeView() {
      return uploadView('video', uploads, {
        arrived() {
          const words = make('p');
          words.append(
            make('strong', 'Uploaded video.'),
            ' It may take a few minutes before it plays.'
          );
          return [words];
        },
        // A locked phone drops the upload.
        busy: ({ state, progress }) => {
          if (state === 'waiting') return 'Waiting to upload…';
          const doing =
            progress < 1 ? 'Uploading video' : 'Finishing the upload';
          return `${doing}… Keep this page open and the screen on.`;
        },
        showPercent: true,
      });
    },
  });
