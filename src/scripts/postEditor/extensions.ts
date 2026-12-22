/**
 * What the editor can hold: exactly the blocks `parsePostContent` accepts, so
 * that opening a post and saving it changes nothing.
 */
import type { Extensions } from '@tiptap/core';
import { ListItem } from '@tiptap/extension-list';
import { Placeholder } from '@tiptap/extensions';
import StarterKit from '@tiptap/starter-kit';
import { isHref } from '@/lib/posts/validate';
import { box, named } from './box';
import { embed } from './embed';

const BOXES = [
  box(
    'photo',
    { mediaId: null, width: null, height: null, alt: '', caption: '' },
    ({ caption, alt }) => named('Photo', caption || alt)
  ),
  embed,
  box(
    'video',
    { publicId: null, width: null, height: null },
    () => 'Uploaded video'
  ),
  box('products', { items: [] }, ({ items }) =>
    named('Products', items.map((item) => item.name).join(', '))
  ),
];

export const editorExtensions = (): Extensions => [
  StarterKit.configure({
    heading: { levels: [2, 3] },
    code: false,
    codeBlock: false,
    strike: false,
    underline: false,
    listItem: false, // Replaced below.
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
  ...BOXES,
];
