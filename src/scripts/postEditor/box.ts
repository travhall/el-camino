/** The editor node shared by the blocks that are not text. */
import { Node } from '@tiptap/core';
import type { Block } from '@/lib/posts/types';
import { parsePostContent } from '@/lib/posts/validate';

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

export const named = (kind: string, detail: string) =>
  detail ? `${kind}: ${detail}` : kind;
