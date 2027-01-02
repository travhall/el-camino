/** The rows of the admin's post list. */
import { isDeepStrictEqual } from 'node:util';
import { LEGAL_SLUGS } from '@/lib/content/source';
import type { Product } from '@/lib/square/types';
import type { BigCard } from './bigCard';
import { missingProductIds } from './productSearch';
import { hasPassed } from './eventDate';
import { isBlank, postStatus, type PostStatus } from './publish';
import { walk } from './text';
import { DEFAULT_SECTIONS, sectionOf, type Sections } from './sections';
import type { PostContent, PostRecord } from './types';

export const VIEWS = ['all', 'published', 'drafts', 'events'] as const;
export type View = (typeof VIEWS)[number];

export interface RowEvent {
  /** YYYY-MM-DD; absent for a ticked post with no event in it. */
  date?: string;
  /** "Jan 9, 2027" */
  day?: string;
  past: boolean;
}

export interface PostRow {
  id: string;
  title: string;
  status: PostStatus;
  /** "Mar 31, 2026", "Saved Dec 20" or "Live since Mar 31 · edited Dec 20". */
  date: string;
  /** When the draft was last saved, to sort by. */
  edited: string;
  /** Its address on the site, while it is published. */
  slug?: string;
  /** These are a post's, not a legal page's. The cover is a media id. */
  section?: string;
  cover?: string;
  /** A named post the site would have no picture for. */
  noCover?: true;
  /** Picked Products the shop no longer has. */
  missing: number;
  /** Set on the one post the home page draws big, and why it is that one. */
  bigCard?: 'picked' | 'newest';
  /** A draft that gets the big card once it is published. */
  bigCardNext?: true;
  /** A new post nothing was written in. */
  blank?: true;
  /** What the search box looks through, in small letters. */
  search: string;
  /** Set for a post that is an event. */
  event?: RowEvent;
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

const events = ({ doc }: PostContent) =>
  Array.from(walk(doc.content)).flatMap((block) =>
    block.type === 'event' ? [block.attrs] : []
  );

/** The next event still to come, else the latest one there was. */
function rowEvent(content: PostContent, now: Date): RowEvent | undefined {
  const dates = events(content)
    .map(({ date }) => date)
    .sort();
  const date = dates.find((day) => !hasPassed(day, now)) ?? dates.at(-1);
  if (!date) return content.event ? { past: false } : undefined;
  return {
    date,
    day: day(`${date}T12:00:00Z`, true),
    past: hasPassed(date, now),
  };
}

/** The cover, else the first photo, which the site then shows. */
function picture({ cover, doc }: PostContent): string | undefined {
  if (cover) return cover.mediaId;
  for (const block of walk(doc.content)) {
    if (block.type === 'photo') return block.attrs.mediaId;
  }
}

/** What a post shows beside its title. */
function looks(content: PostContent, sections: Sections) {
  const cover = picture(content);
  return {
    section: sectionOf(sections, content.section).name,
    ...(cover && { cover }),
    ...(!cover && content.title.trim() && { noCover: true as const }),
  };
}

/** Where a post stands in time, as its row says it. */
function when(post: PostRecord, now: Date): string {
  const short = (iso: string) =>
    day(iso, new Date(iso).getFullYear() !== now.getFullYear());
  if (!post.published || !post.publishedAt) {
    return `Saved ${short(post.updatedAt)}`;
  }
  return statusOf(post) === 'Published'
    ? day(post.publishedAt, true)
    : `Live since ${short(post.publishedAt)} · edited ${short(post.updatedAt)}`;
}

const searchText = (content: PostContent, title: string, sections: Sections) =>
  [
    title,
    sectionOf(sections, content.section).name,
    ...content.tags.map(({ name }) => name),
    ...events(content).map(({ name }) => name),
  ]
    .join(' ')
    .toLowerCase();

const row = (
  post: PostRecord,
  catalog: Product[],
  now: Date,
  sections: Sections
): PostRow => ({
  id: post.id,
  title: post.draft.title.trim() || 'Untitled',
  status: statusOf(post),
  date: when(post, now),
  edited: post.updatedAt,
  ...(post.published && post.slug && { slug: post.slug }),
  ...(post.kind === 'post' && looks(post.draft, sections)),
  missing: missingProductIds(post.draft.doc, catalog).length,
  search: searchText(
    post.draft,
    post.draft.title.trim() || 'Untitled',
    sections
  ),
  ...(rowEvent(post.draft, now) && { event: rowEvent(post.draft, now) }),
});

const sortedBy = (records: PostRecord[], key: (post: PostRecord) => string) =>
  [...records].sort((a, b) => key(b).localeCompare(key(a)));

/** Where a legal page comes in the footer; any other page after them. */
const footerOrder = ({ slug }: PostRecord) => {
  const at = LEGAL_SLUGS.indexOf(slug ?? '');
  return at < 0 ? LEGAL_SLUGS.length : at;
};

/** As the home page picks it: the chosen post, else the newest. */
function bigCardOf(posts: PostRecord[], { id, next }: BigCard) {
  const live = sortedBy(
    posts.filter((post) => post.published),
    (post) => post.publishedAt ?? ''
  );
  const picked = live.find((post) => post.id === id);
  return {
    id: (picked ?? live[0])?.id,
    why: picked ? ('picked' as const) : ('newest' as const),
    next,
  };
}

/**
 * `catalog` is empty when it was not needed or could not be read. `card` is
 * null while visitors do not read these posts, so that none of them is big. The
 * big one comes first, whatever its date, so an old choice is not forgotten.
 */
export function listing(
  records: PostRecord[],
  now = new Date(),
  catalog: Product[] = [],
  card: BigCard | null = null,
  sections: Sections = DEFAULT_SECTIONS
) {
  const toRow = (post: PostRecord) => row(post, catalog, now, sections);
  const kept = records.filter((post) => !post.trashedAt);
  const posts = kept.filter((post) => post.kind === 'post');
  const big = card && bigCardOf(posts, card);
  return {
    posts: sortedBy(
      posts,
      (post) => (post.published && post.publishedAt) || post.updatedAt
    )
      .sort((a, b) => Number(b.id === big?.id) - Number(a.id === big?.id))
      .map((post) => ({
        ...toRow(post),
        ...(post.id === big?.id && { bigCard: big.why }),
        ...(post.id === big?.next && { bigCardNext: true as const }),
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

export const viewOf = (name: string | null): View =>
  VIEWS.find((view) => view === name) ?? 'all';

/** The posts a view shows, under the headings it shows them. */
export function groups(
  posts: PostRow[],
  view: View
): { name: string; list: PostRow[] }[] {
  if (view === 'all') return [{ name: 'Posts', list: posts }];
  // A post with changes not yet on the site is both of these.
  if (view === 'drafts') {
    const list = posts.filter((post) => post.status !== 'Published');
    return [{ name: 'Not published', list }];
  }
  if (view === 'published') {
    const list = posts.filter((post) => post.status !== 'Draft');
    return [{ name: 'Published', list }];
  }

  const dated = posts.filter((post) => post.event?.date);
  const by = (a: PostRow, b: PostRow) =>
    a.event!.date!.localeCompare(b.event!.date!);
  const found = [
    {
      name: 'Upcoming',
      list: dated.filter((post) => !post.event!.past).sort(by),
    },
    {
      name: 'Past',
      list: dated.filter((post) => post.event!.past).sort((a, b) => by(b, a)),
    },
    {
      name: 'No date',
      list: posts.filter((post) => post.event && !post.event.date),
    },
  ].filter(({ list }) => list.length > 0);
  return found.length > 0 ? found : [{ name: 'Events', list: [] }];
}
