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

/**
 * `takesBigCard`: this post is about to be the newest, and no post is ticked,
 * so the home page will draw it big.
 */
export function publishProblems(
  c: PostContent,
  { takesBigCard = false } = {}
): {
  blocking: string[];
  warnings: string[];
} {
  const hasBody =
    docText(c.doc) !== '' ||
    Array.from(walk(c.doc.content)).some(
      (block) => !TEXT_BLOCKS.has(block.type)
    );
  return {
    blocking: [
      ...(c.title.trim() ? [] : ['Add a title']),
      ...(hasBody ? [] : ['Write something first']),
    ],
    warnings: [
      ...(c.cover ? [] : ['No cover photo']),
      ...(takesBigCard && !c.featured
        ? [
            'No post is ticked for the big card on the home page, so this one will take it',
          ]
        : []),
    ],
  };
}
