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
  blockquote: ['cite'],
  photo: ['mediaId', 'width', 'height', 'alt', 'caption'],
  embed: ['provider', 'id', 'hash'],
  video: ['publicId', 'width', 'height'],
  products: ['items', 'style'],
  event: [
    'name',
    'date',
    'start',
    'end',
    'location',
    'description',
    'url',
    'registrationRequired',
    'photo',
  ],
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

/**
 * Null for a photo or video that has not arrived: it is not part of the post
 * yet.
 */
function clean(node: Json): Json | null {
  const { type = '' } = node;
  if (type === 'photo' && !node.attrs?.mediaId) return null;
  if (type === 'video' && !node.attrs?.publicId) return null;
  if (type === 'text') {
    const kept = marks(node);
    return { type, text: node.text, ...(kept.length && { marks: kept }) };
  }
  const attrs = (KEEPS[type] ?? []).flatMap((name) => {
    const value = node.attrs?.[name];
    // An event says that it has no photo, rather than saying nothing.
    if (name === 'photo') return [[name, value ?? null]];
    // A quote's name typed and emptied again says nothing.
    const none = value === null || value === undefined;
    return none || (name === 'cite' && value === '') ? [] : [[name, value]];
  });
  let content = node.content?.flatMap((child) => clean(child) ?? []);
  // These cannot be empty: one may have held only an upload still on its way.
  if (content && !content.length) {
    if (type === 'listItem' || type === 'blockquote') {
      content = [{ type: 'paragraph' }];
    }
  }
  return {
    type,
    ...(attrs.length && { attrs: Object.fromEntries(attrs) }),
    ...(content && { content }),
  };
}

export function toDoc(json: unknown): PostDoc {
  let blocks = (json as Json).content ?? [];
  // The editor puts an empty line after a block that cannot be typed in, so
  // that there is somewhere to tap. It is not part of the post.
  const last = blocks.at(-1);
  const before = blocks.at(-2);
  if (
    last?.type === 'paragraph' &&
    !last.content &&
    before &&
    before.type !== 'paragraph'
  ) {
    blocks = blocks.slice(0, -1);
  }
  const content = blocks.flatMap((block) => clean(block) ?? []);
  return { type: 'doc', content: content as PostDoc['content'] };
}
