/** What stands between a draft and publishing it. Pure: the editor uses it too. */
import { docText, walk } from './text';
import type { Block, PostContent } from './types';

/** Blocks that show nothing without words. Any other block is content. */
const TEXT_BLOCKS = new Set<Block['type']>([
  'paragraph',
  'heading',
  'bulletList',
  'orderedList',
  'blockquote',
  'horizontalRule',
]);

export type PostStatus =
  'Draft' | 'Published' | 'Published · unpublished changes';

/** What the list and the editor say of a post. */
export function postStatus(published: boolean, changed: boolean): PostStatus {
  if (!published) return 'Draft';
  return changed ? 'Published · unpublished changes' : 'Published';
}

const hasBody = (c: PostContent) =>
  docText(c.doc) !== '' ||
  Array.from(walk(c.doc.content)).some((block) => !TEXT_BLOCKS.has(block.type));

/** Nothing written or picked: what "New post" makes, before anyone types. */
export function isBlank(c: PostContent): boolean {
  return (
    !c.title.trim() &&
    !hasBody(c) &&
    !c.cover &&
    !c.tags.length &&
    !c.summary.trim() &&
    !c.event
  );
}

/**
 * `bigCard`: publishing this gives it the big card on the home page, because it
 * was chosen or because nothing was and it will be the newest.
 */
export function publishProblems(
  c: PostContent,
  { bigCard }: { bigCard?: 'picked' | 'newest' } = {}
): {
  blocking: string[];
  warnings: string[];
} {
  // A post with a photo in it has a picture to show without a cover.
  const pictured =
    c.cover || Array.from(walk(c.doc.content)).some((b) => b.type === 'photo');
  return {
    blocking: [
      ...(c.title.trim() ? [] : ['Add a title']),
      ...(hasBody(c) ? [] : ['Write something first']),
    ],
    warnings: [
      ...(pictured ? [] : ['No cover photo']),
      ...(bigCard === 'picked'
        ? ['It will be the big card on the home page']
        : bigCard === 'newest'
          ? [
              'No post is picked for the big card on the home page, so this one will take it',
            ]
          : []),
    ],
  };
}
