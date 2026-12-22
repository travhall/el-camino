/**
 * What the editor can hold: exactly the blocks `parsePostContent` accepts, so
 * that opening a post and saving it changes nothing.
 */
import { Node, type Extensions } from '@tiptap/core';
import { ListItem } from '@tiptap/extension-list';
import { Placeholder } from '@tiptap/extensions';
import StarterKit from '@tiptap/starter-kit';
import { embedFrame } from '@/lib/posts/embeds';
import type { Block } from '@/lib/posts/types';
import { isHref, parsePostContent } from '@/lib/posts/validate';

type Name = 'photo' | 'embed' | 'video' | 'products';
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
function box<N extends Name>(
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

const named = (kind: string, detail: string) =>
  detail ? `${kind}: ${detail}` : kind;

const BOXES = [
  box(
    'photo',
    { mediaId: null, width: null, height: null, alt: '', caption: '' },
    ({ caption, alt }) => named('Photo', caption || alt)
  ),
  box('embed', { provider: null, id: null, hash: null }, (attrs) =>
    // `isEmbed` has passed for anything the store holds or a paste brought.
    named(
      embedFrame({ ...attrs, hash: attrs.hash ?? undefined }).title,
      attrs.id
    )
  ),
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
