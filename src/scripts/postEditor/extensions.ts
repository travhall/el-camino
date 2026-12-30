/**
 * What the editor can hold: exactly the blocks `parsePostContent` accepts, so
 * that opening a post and saving it changes nothing.
 */
import type { Extensions } from '@tiptap/core';
import { ListItem } from '@tiptap/extension-list';
import { Placeholder } from '@tiptap/extensions';
import StarterKit from '@tiptap/starter-kit';
import { isHref } from '@/lib/posts/validate';
import { embed } from './embed';
import { event } from './eventNode';
import { movable } from './movable';
import { photo } from './photoNode';
import { createUploads, type Uploads } from './photos';
import { products } from './productsNode';
import { quote } from './quoteCite';
import { video } from './videoNode';
import { createVideoUploads, type VideoUploads } from './videoUpload';

export const editorExtensions = (
  uploads: Uploads = createUploads(),
  /** Ids of picked Products the shop no longer has. */
  missing: ReadonlySet<string> = new Set(),
  videos: VideoUploads = createVideoUploads()
): Extensions => [
  StarterKit.configure({
    heading: { levels: [2, 3] },
    code: false,
    codeBlock: false,
    strike: false,
    underline: false,
    listItem: false, // Replaced below.
    blockquote: false, // Replaced below.
    link: {
      openOnClick: false,
      defaultProtocol: 'https',
      // The same rule as the store's, for typed, pasted and toolbar links.
      isAllowedUri: isHref,
    },
  }),
  // A list item may start with something other than a line of text, as
  // imported ones can. A paragraph is still what a new line becomes.
  ListItem.extend({ content: '(paragraph | block) block*' }),
  Placeholder.configure({ placeholder: 'Write your post…' }),
  movable(photo(uploads)),
  movable(embed),
  movable(video(videos)),
  movable(products(missing)),
  movable(event),
  quote,
];
