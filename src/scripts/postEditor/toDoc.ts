/**
 * The editor's JSON as our blocks. Tiptap adds attributes of its own (a link's
 * `target`, a list's `start`), which are left behind here: the store keeps only
 * what `parsePostContent` names.
 */
import type { PostDoc } from '@/lib/posts/types';
import { isHref } from '@/lib/posts/validate';

interface Json {
  type?: string;
  attrs?: Record<string, unknown>;
  content?: Json[];
  text?: string;
  marks?: { type: string; attrs?: Record<string, unknown> }[];
}

/** Which settings each block keeps. A block without an entry keeps none. */
const KEEPS: Record<string, string[]> = {
  heading: ['level'],
  photo: ['mediaId', 'width', 'height', 'alt', 'caption'],
  embed: ['provider', 'id', 'hash'],
  video: ['publicId', 'width', 'height'],
  products: ['items'],
};

function marks(node: Json) {
  return (node.marks ?? []).flatMap(({ type, attrs }) => {
    if (type === 'bold' || type === 'italic') return [{ type }];
    const href = attrs?.href;
    // A link the store refuses would stop the whole post from saving.
    return type === 'link' && typeof href === 'string' && isHref(href)
      ? [{ type, attrs: { href } }]
      : [];
  });
}

function clean(node: Json): Json {
  const { type = '' } = node;
  if (type === 'text') {
    const kept = marks(node);
    return { type, text: node.text, ...(kept.length && { marks: kept }) };
  }
  const attrs = (KEEPS[type] ?? []).flatMap((name) => {
    const value = node.attrs?.[name];
    return value === null || value === undefined ? [] : [[name, value]];
  });
  return {
    type,
    ...(attrs.length && { attrs: Object.fromEntries(attrs) }),
    ...(node.content && { content: node.content.map(clean) }),
  };
}

export function toDoc(json: unknown): PostDoc {
  const content = (clean(json as Json).content ?? []) as PostDoc['content'];
  // The editor puts an empty line after a block that cannot be typed in, so
  // that there is somewhere to tap. It is not part of the post.
  const last = content.at(-1);
  const before = content.at(-2);
  if (
    last?.type === 'paragraph' &&
    !last.content &&
    before &&
    before.type !== 'paragraph'
  ) {
    content.pop();
  }
  return { type: 'doc', content };
}
