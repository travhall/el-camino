/** The rows of the admin's post list. */
import { isDeepStrictEqual } from 'node:util';
import { LEGAL_SLUGS } from '@/lib/content/source';
import type { PostRecord } from './types';

export interface PostRow {
  id: string;
  title: string;
  status: 'Draft' | 'Published' | 'Published · unpublished changes';
  date: string;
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

function status({ draft, published }: PostRecord): PostRow['status'] {
  if (!published) return 'Draft';
  return isDeepStrictEqual(draft, published)
    ? 'Published'
    : 'Published · unpublished changes';
}

const row = (post: PostRecord): PostRow => ({
  id: post.id,
  title: post.draft.title.trim() || 'Untitled',
  status: status(post),
  date:
    post.published && post.publishedAt
      ? day(post.publishedAt, true)
      : `Saved ${day(post.updatedAt, false)}`,
});

const sortedBy = (records: PostRecord[], key: (post: PostRecord) => string) =>
  [...records].sort((a, b) => key(b).localeCompare(key(a)));

/** Where a legal page comes in the footer; any other page after them. */
const footerOrder = ({ slug }: PostRecord) => {
  const at = LEGAL_SLUGS.indexOf(slug ?? '');
  return at < 0 ? LEGAL_SLUGS.length : at;
};

export function listing(records: PostRecord[], now = new Date()) {
  const kept = records.filter((post) => !post.trashedAt);
  return {
    posts: sortedBy(
      kept.filter((post) => post.kind === 'post'),
      (post) => (post.published && post.publishedAt) || post.updatedAt
    ).map(row),
    pages: kept
      .filter((post) => post.kind === 'page')
      .sort((a, b) => footerOrder(a) - footerOrder(b))
      .map(row),
    trash: sortedBy(
      records.filter(
        (post) =>
          post.trashedAt &&
          now.getTime() - Date.parse(post.trashedAt) <= TRASH_MS
      ),
      (post) => post.trashedAt!
    ).map(row),
  };
}
