/**
 * The post store on Netlify Blobs: the only copy of what the shop writes.
 *
 * Keys in the `posts` store:
 *   post/<id>                  one `PostRecord`, written only on a condition
 *   version/<id>/<replacedAt>  published content that a republish replaced
 *   index                      what listings read; rebuilt from the records
 *
 * A store that fails is a `ContentUnavailable`, never "no posts".
 */
import { getStore } from '@netlify/blobs';
import { createSlug } from '@/lib/square/slugUtils';
import { mediaPath } from './mediaPath';
import { docText, summaryOf, walk } from './text';
import type { Cover, PostContent, PostRecord, Section, Tag } from './types';

export class ContentUnavailable extends Error {
  name = 'ContentUnavailable';
}

export interface Stored {
  post: PostRecord;
  etag: string;
}

export interface IndexEntry {
  id: string;
  kind: 'post' | 'page';
  slug: string;
  title: string;
  publishedAt: string;
  updatedAt: string;
  author: string;
  section: Section;
  event: boolean;
  featured: boolean;
  tags: Tag[];
  summary: string;
  cover: Cover | null;
  text: string;
  thumbUrl: string | null;
}

const INDEX = 'index';
const VERSIONS_KEPT = 10;
// Ids arrive from requests and go into a URL path, where `..` or `?` would
// reach another key.
const ID = /^[\w-]{1,64}$/;

const postKey = (id: string) => `post/${id}`;

const store = () => getStore({ name: 'posts', consistency: 'strong' });

async function guarded<T>(doing: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof ContentUnavailable) throw error;
    throw new ContentUnavailable(`Could not ${doing}`, { cause: error });
  }
}

/** The new etag, or null when the condition refused the write. */
async function writeIf(
  key: string,
  value: unknown,
  condition: { onlyIfNew: true } | { onlyIfMatch: string }
): Promise<string | null> {
  const result = await store().setJSON(key, value, condition);
  if (!result.modified) return null;
  // @netlify/blobs reports every answer but 412 to a conditional write as
  // `modified`, a failed write included. Only a real one carries an etag.
  if (!result.etag) throw new ContentUnavailable(`Could not write ${key}`);
  return result.etag;
}

async function readRecord(id: string): Promise<Stored | null> {
  if (!ID.test(id)) return null;
  const blobs = store();
  const key = postKey(id);
  const found = await blobs.getWithMetadata(key, { type: 'json' });
  if (!found) return null;
  if (found.etag) return { post: found.data, etag: found.etag };

  // The local Blobs server sends no etag with a read, only with a list. Take it
  // first and read again: an etag older than the data can only cause a
  // conflict, never an overwrite.
  const listed = await blobs.list({ prefix: key });
  const etag = listed.blobs.find((blob) => blob.key === key)?.etag;
  if (!etag) throw new ContentUnavailable(`No etag for ${key}`);
  const post = await blobs.get(key, { type: 'json' });
  return post && { post, etag };
}

async function readAll(): Promise<PostRecord[]> {
  const blobs = store();
  const listed = await blobs.list({ prefix: 'post/' });
  const records = await Promise.all(
    listed.blobs.map(
      ({ key }) =>
        blobs.get(key, { type: 'json' }) as Promise<PostRecord | null>
    )
  );
  return records.filter((record): record is PostRecord => record !== null);
}

/** Null if a post with this id already exists. */
export function createPost({
  id = crypto.randomUUID(),
  kind,
  slug,
  author,
  content,
}: {
  id?: string;
  kind: 'post' | 'page';
  slug?: string;
  author: string;
  content: PostContent;
}): Promise<Stored | null> {
  // A caller's mistake, not an unreadable store.
  if (!ID.test(id)) return Promise.reject(new Error('Invalid post id'));
  return guarded('create the post', async () => {
    const post: PostRecord = {
      id,
      kind,
      slug: slug || null,
      draft: content,
      published: null,
      author,
      publishedAt: null,
      updatedAt: new Date().toISOString(),
      trashedAt: null,
    };
    const etag = await writeIf(postKey(id), post, { onlyIfNew: true });
    return etag === null ? null : { post, etag };
  });
}

export function getPost(id: string): Promise<Stored | null> {
  return guarded('read the post', () => readRecord(id));
}

/** Writes only if the record is still the one `etag` was read with. */
export function savePost(
  post: PostRecord,
  etag: string
): Promise<{ ok: true; etag: string } | { ok: false; reason: 'conflict' }> {
  return guarded('save the post', async () => {
    const conflict = { ok: false, reason: 'conflict' } as const;
    // The client drops an empty `onlyIfMatch` and writes unconditionally.
    if (!etag || !ID.test(post.id)) return conflict;
    const next = await writeIf(
      postKey(post.id),
      { ...post, updatedAt: new Date().toISOString() },
      { onlyIfMatch: etag }
    );
    return next === null ? conflict : { ok: true, etag: next };
  });
}

/** `wanted`, or `wanted-2`, `-3`, … if another record of the kind has it. */
async function freeSlug({ id, kind, slug, draft }: PostRecord) {
  const wanted = slug || createSlug(draft.title) || 'post';
  const taken = new Set(
    (await readAll())
      .filter((other) => other.id !== id && other.kind === kind)
      .map((other) => other.slug)
  );
  let free = wanted;
  for (let n = 2; taken.has(free); n++) free = `${wanted}-${n}`;
  return free;
}

async function pruneVersions(id: string) {
  const blobs = store();
  const listed = await blobs.list({ prefix: `version/${id}/` });
  // The keys end in ISO times, so they sort oldest first.
  const old = listed.blobs
    .map((blob) => blob.key)
    .sort()
    .slice(0, -VERSIONS_KEPT);
  await Promise.all(old.map((key) => blobs.delete(key)));
}

/**
 * Publish the draft. `at` dates a post that has never been published (the
 * importer keeps WordPress dates). The URL does not change after that.
 */
export function publishPost(
  id: string,
  etag: string,
  at?: string
): Promise<
  | { ok: true; etag: string; post: PostRecord }
  | { ok: false; reason: 'conflict' | 'missing' }
> {
  return guarded('publish the post', async () => {
    const conflict = { ok: false, reason: 'conflict' } as const;
    const current = await readRecord(id);
    if (!current) return { ok: false, reason: 'missing' };
    if (current.etag !== etag) return conflict;

    const record = current.post;
    const now = new Date().toISOString();
    const post: PostRecord = {
      ...record,
      slug:
        record.publishedAt && record.slug
          ? record.slug
          : await freeSlug(record),
      published: record.draft,
      publishedAt:
        record.publishedAt ?? (at ? new Date(at).toISOString() : now),
      updatedAt: now,
    };

    // Kept before the record is overwritten, so a failure loses nothing.
    if (record.published) {
      await store().setJSON(`version/${id}/${now}`, record.published);
    }
    const next = await writeIf(postKey(id), post, { onlyIfMatch: etag });
    if (next === null) return conflict;

    await rebuildIndex();
    if (record.published) {
      // Housekeeping: the post is live, so this must not report a failure.
      await pruneVersions(id).catch((error) =>
        console.error(`[posts] Could not prune versions of ${id}:`, error)
      );
    }
    return { ok: true, etag: next, post };
  });
}

/** Every record: drafts, pages and trash included. */
export function listPosts(): Promise<PostRecord[]> {
  return guarded('list the posts', readAll);
}

function thumbUrl({ cover, doc }: PostContent): string | null {
  if (cover) return mediaPath(cover.mediaId);
  for (const block of walk(doc.content)) {
    if (block.type === 'embed' && block.attrs.provider === 'youtube') {
      return `https://i.ytimg.com/vi/${block.attrs.id}/hqdefault.jpg`;
    }
  }
  return null;
}

function indexEntries(records: PostRecord[]): IndexEntry[] {
  return records
    .flatMap((post) => {
      const { published, slug, publishedAt } = post;
      if (!published || !slug || !publishedAt || post.trashedAt) return [];
      return [
        {
          id: post.id,
          kind: post.kind,
          slug,
          title: published.title,
          publishedAt,
          updatedAt: post.updatedAt,
          author: post.author,
          section: published.section,
          event: published.event,
          featured: published.featured,
          tags: published.tags,
          summary: summaryOf(published),
          cover: published.cover,
          text: docText(published.doc),
          thumbUrl: thumbUrl(published),
        },
      ];
    })
    .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
}

export function rebuildIndex(): Promise<IndexEntry[]> {
  return guarded('rebuild the post index', async () => {
    const entries = indexEntries(await readAll());
    await store().setJSON(INDEX, entries);
    return entries;
  });
}

/** Published posts and pages that are not in the trash, newest first. */
export function readIndex(): Promise<IndexEntry[]> {
  return guarded('read the post index', async () => {
    const index: IndexEntry[] | null = await store().get(INDEX, {
      type: 'json',
    });
    if (index) return index;
    const entries = indexEntries(await readAll());
    // Only if still missing: a publish may have written a newer one meanwhile.
    await writeIf(INDEX, entries, { onlyIfNew: true });
    return entries;
  });
}
