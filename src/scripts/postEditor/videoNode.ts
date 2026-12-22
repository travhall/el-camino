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
        arrived: () => [make('strong', 'Uploaded video')],
        // A locked phone drops the upload.
        busy: ({ state, progress }) => {
          if (state === 'waiting') return 'Waiting to upload…';
          const doing =
            progress < 1 ? 'Uploading video' : 'Finishing the upload';
          return `${doing}… Keep this page open.`;
        },
        showPercent: true,
      });
    },
  });
