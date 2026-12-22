/** The rows of the admin's post list. */
import { isDeepStrictEqual } from 'node:util';
import { LEGAL_SLUGS } from '@/lib/content/source';
import type { Product } from '@/lib/square/types';
import { missingProductIds } from './productSearch';
import { isBlank, postStatus, type PostStatus } from './publish';
import type { PostRecord } from './types';

export interface PostRow {
  id: string;
  title: string;
  status: PostStatus;
  date: string;
  /** Picked Products the shop no longer has. */
  missing: number;
  /** Set on the one post the home page draws big. */
  bigCard?: true;
  /** A new post nothing was written in. */
  blank?: true;
}

/** As `purgeOldTrash`: older than this is gone, or is kept only for imports. */
const TRASH_MS = 30 * 24 * 60 * 60 * 1000;

const day = (iso: string, year: boolean) =>
  new Date(iso).toLocaleDateString('en-US', {
    timeZone: 'America/Chicago',
    month: 'short',
    day: 'numeric',
    ...(year && { year: 'numeric' }),
  });

export const statusOf = ({ draft, published }: PostRecord) =>
  postStatus(Boolean(published), !isDeepStrictEqual(draft, published));

const row = (post: PostRecord, catalog: Product[]): PostRow => ({
  id: post.id,
  title: post.draft.title.trim() || 'Untitled',
  status: statusOf(post),
  date:
    post.published && post.publishedAt
      ? day(post.publishedAt, true)
      : `Saved ${day(post.updatedAt, false)}`,
  missing: missingProductIds(post.draft.doc, catalog).length,
});

const sortedBy = (records: PostRecord[], key: (post: PostRecord) => string) =>
  [...records].sort((a, b) => key(b).localeCompare(key(a)));

/** Where a legal page comes in the footer; any other page after them. */
const footerOrder = ({ slug }: PostRecord) => {
  const at = LEGAL_SLUGS.indexOf(slug ?? '');
  return at < 0 ? LEGAL_SLUGS.length : at;
};

/** As the home page picks it: the newest ticked post, else the newest. */
function bigCardId(posts: PostRecord[]): string | undefined {
  const live = sortedBy(
    posts.filter((post) => post.published),
    (post) => post.publishedAt ?? ''
  );
  return (live.find((post) => post.published!.featured) ?? live[0])?.id;
}

/**
 * `catalog` is empty when it was not needed or could not be read. `onHome` is
 * whether visitors read these posts, and so whether one of them is big.
 */
export function listing(
  records: PostRecord[],
  now = new Date(),
  catalog: Product[] = [],
  onHome = false
) {
  const toRow = (post: PostRecord) => row(post, catalog);
  const kept = records.filter((post) => !post.trashedAt);
  const posts = kept.filter((post) => post.kind === 'post');
  const big = onHome ? bigCardId(posts) : undefined;
  return {
    posts: sortedBy(
      posts,
      (post) => (post.published && post.publishedAt) || post.updatedAt
    ).map((post) => ({
      ...toRow(post),
      ...(post.id === big && { bigCard: true as const }),
      // Hidden unless this phone holds text for it that was never sent.
      ...(!post.published && isBlank(post.draft) && { blank: true as const }),
    })),
    pages: kept
      .filter((post) => post.kind === 'page')
      .sort((a, b) => footerOrder(a) - footerOrder(b))
      .map(toRow),
    trash: sortedBy(
      records.filter(
        (post) =>
          post.trashedAt &&
          now.getTime() - Date.parse(post.trashedAt) <= TRASH_MS
      ),
      (post) => post.trashedAt!
    ).map(toRow),
  };
}
