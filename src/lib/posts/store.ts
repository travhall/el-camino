/**
 * The post store on Netlify Blobs: the only copy of what the shop writes.
 *
 * Keys in the `posts` store:
 *   post/<id>                  one `PostRecord`, written only on a condition
 *   version/<id>/<replacedAt>  published content that was replaced or taken down
 *   index                      what listings read; rebuilt from the records,
 *                              written only on a condition
 *
 * A store that fails is a `ContentUnavailable`, never "no posts".
 */
import { isDeepStrictEqual } from 'node:util';
import { getStore } from '@netlify/blobs';
import { createSlug } from '@/lib/square/slugUtils';
import { cloudinaryConfig, posterUrl } from './cloudinary';
import { youtubeThumbnail } from './embeds';
import { isBlank } from './publish';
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
const INDEX_ATTEMPTS = 5;
const TRASH_DAYS = 30;
// A version's name is the time it was replaced. Also from requests, into a key.
const VERSION_AT = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/;
// Ids arrive from requests and go into a URL path, where `..` or `?` would
// reach another key.
const ID = /^[\w-]{1,64}$/;

const postKey = (id: string) => `post/${id}`;
const versionsOf = (id: string) => `version/${id}/`;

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

/** A value with the etag a conditional write of it needs. */
async function readWithEtag<T>(
  key: string
): Promise<{ data: T; etag: string } | null> {
  const blobs = store();
  const found = await blobs.getWithMetadata(key, { type: 'json' });
  if (!found) return null;
  if (found.etag) return { data: found.data, etag: found.etag };

  // The local Blobs server sends no etag with a read, only with a list. Take it
  // first and read again: an etag older than the data can only cause a
  // conflict, never an overwrite.
  const listed = await blobs.list({ prefix: key });
  const etag = listed.blobs.find((blob) => blob.key === key)?.etag;
  if (!etag) throw new ContentUnavailable(`No etag for ${key}`);
  const data = await blobs.get(key, { type: 'json' });
  return data && { data, etag };
}

async function readRecord(id: string): Promise<Stored | null> {
  if (!ID.test(id)) return null;
  const found = await readWithEtag<PostRecord>(postKey(id));
  return found && { post: found.data, etag: found.etag };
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
  const listed = await blobs.list({ prefix: versionsOf(id) });
  // The keys end in ISO times, so they sort oldest first.
  const old = listed.blobs
    .map((blob) => blob.key)
    .sort()
    .slice(0, -VERSIONS_KEPT);
  await Promise.all(old.map((key) => blobs.delete(key)));
}

/** Kept before the record is overwritten, so a failure loses nothing. */
const keepVersion = (id: string, content: PostContent, at: string) =>
  store().setJSON(`${versionsOf(id)}${at}`, content);

// After a record is written, nothing below may report a failure.

/** Housekeeping only. */
const pruneQuietly = (id: string) =>
  pruneVersions(id).catch((error) =>
    console.error(`[posts] Could not prune versions of ${id}:`, error)
  );

/** False if the listings still show what they showed before. */
const reindex = (id: string) =>
  rebuildIndex().then(
    () => true,
    (error) => {
      console.error(`[posts] ${id} is saved but not indexed:`, error);
      return false;
    }
  );

/**
 * Publish the draft. `at` dates a post that has never been published (the
 * importer keeps WordPress dates). The URL does not change after that.
 *
 * `ok` means the post is published and `etag` is its new one. `indexed: false`
 * means listings do not show the change yet: call `rebuildIndex` again.
 */
export function publishPost(
  id: string,
  etag: string,
  at?: string,
  /** For an import: when it was last changed where it came from. */
  modified?: string
): Promise<
  | { ok: true; etag: string; post: PostRecord; indexed: boolean }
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
      modifiedAt: modified ? new Date(modified).toISOString() : now,
      publishedFrom: etag,
      updatedAt: now,
    };

    // Publishing the same again replaces nothing: a version of it would push
    // a real one out.
    const replaced =
      record.published && !isDeepStrictEqual(record.published, record.draft);
    if (replaced) await keepVersion(id, record.published!, now);
    const next = await writeIf(postKey(id), post, { onlyIfMatch: etag });
    if (next === null) return conflict;

    const indexed = await reindex(id);
    if (replaced) await pruneQuietly(id);
    return { ok: true, etag: next, post, indexed };
  });
}

export type SaveResult =
  { ok: true; etag: string } | { ok: false; reason: 'conflict' | 'missing' };

/** For a change the public sees: `indexed: false` means `rebuildIndex` again. */
export type TakeDownResult =
  | { ok: true; etag: string; indexed: boolean }
  | { ok: false; reason: 'conflict' | 'missing' };

/**
 * Change one record, if it is still the one `etag` was read with. `change`
 * answers null when this record has nothing to change ('missing'). Published
 * content that the change takes away is kept as a version first.
 */
function changeRecord(
  id: string,
  etag: string,
  change: (post: PostRecord) => PostRecord | null | Promise<PostRecord | null>
): Promise<SaveResult> {
  return guarded('change the post', async () => {
    const current = await readRecord(id);
    if (!current) return { ok: false, reason: 'missing' };
    if (current.etag !== etag) return { ok: false, reason: 'conflict' };

    const next = await change(current.post);
    if (!next) return { ok: false, reason: 'missing' };

    const dropped = next.published ? null : current.post.published;
    if (dropped) await keepVersion(id, dropped, new Date().toISOString());
    const saved = await savePost(next, etag);
    if (saved.ok && dropped) await pruneQuietly(id);
    return saved;
  });
}

/** `slug` and `publishedAt` stay: the address is the same if it comes back. */
async function takeDown(
  id: string,
  etag: string,
  trashedAt: (post: PostRecord) => string | null
): Promise<TakeDownResult> {
  const result = await changeRecord(id, etag, (post) => ({
    ...post,
    published: null,
    trashedAt: trashedAt(post),
  }));
  return result.ok ? { ...result, indexed: await reindex(id) } : result;
}

export function unpublishPost(
  id: string,
  etag: string
): Promise<TakeDownResult> {
  return takeDown(id, etag, (post) => post.trashedAt);
}

export function trashPost(id: string, etag: string): Promise<TakeDownResult> {
  // Trashing twice must not restart the 30 days.
  return takeDown(
    id,
    etag,
    (post) => post.trashedAt ?? new Date().toISOString()
  );
}

/** Out of the trash as a draft. 'missing' if it is not in the trash. */
export function restorePost(id: string, etag: string): Promise<SaveResult> {
  return changeRecord(id, etag, (post) =>
    post.trashedAt ? { ...post, published: null, trashedAt: null } : null
  );
}

/** 'missing' if nothing is published to go back to. */
export function discardDraft(id: string, etag: string): Promise<SaveResult> {
  return changeRecord(
    id,
    etag,
    (post) => post.published && { ...post, draft: post.published }
  );
}

const readVersionAt = (key: string): Promise<PostContent | null> =>
  store().get(key, { type: 'json' });

/** Earlier published versions, newest first. */
export function listVersions(
  id: string
): Promise<{ at: string; title: string }[]> {
  return guarded('list the versions', async () => {
    if (!ID.test(id)) return [];
    const prefix = versionsOf(id);
    const listed = await store().list({ prefix });
    const keys = listed.blobs
      .map((blob) => blob.key)
      .sort()
      .reverse();
    const found = await Promise.all(
      keys.map(async (key) => {
        const content = await readVersionAt(key);
        return (
          content && { at: key.slice(prefix.length), title: content.title }
        );
      })
    );
    return found.filter((version) => version !== null);
  });
}

/** Put an earlier version into the draft. The live post does not change. */
export function restoreVersion(
  id: string,
  at: string,
  etag: string
): Promise<SaveResult> {
  return changeRecord(id, etag, async (post) => {
    if (!VERSION_AT.test(at)) return null;
    const content = await readVersionAt(`${versionsOf(id)}${at}`);
    return content && { ...post, draft: content };
  });
}

/**
 * Delete posts that have been in the trash for 30 days, and their versions,
 * and drafts that old which nothing was ever written in. Says how many.
 */
export function purgeOldTrash(now = new Date()): Promise<number> {
  return guarded('empty the old trash', async () => {
    const cutoff = now.getTime() - TRASH_DAYS * 24 * 60 * 60 * 1000;
    // The list does not show these, so nothing else would ever remove them.
    // Not sooner: a phone that lost signal may still hold what was typed.
    const abandoned = (post: PostRecord) =>
      !post.publishedAt &&
      isBlank(post.draft) &&
      Date.parse(post.updatedAt) < cutoff;
    const old = (await readAll()).filter(
      (post) =>
        post.kind !== 'page' &&
        // An import skips what it has; without the record it would add it again.
        !post.id.startsWith('wp-') &&
        ((post.trashedAt !== null && Date.parse(post.trashedAt) < cutoff) ||
          abandoned(post))
    );
    const blobs = store();
    for (const { id } of old) {
      // The record last, so a failure part way leaves it to be tried again.
      const listed = await blobs.list({ prefix: versionsOf(id) });
      await Promise.all(listed.blobs.map(({ key }) => blobs.delete(key)));
      await blobs.delete(postKey(id));
    }
    return old.length;
  });
}

/**
 * Every record with the etag a change of it needs, for a list whose rows can
 * act. The etags are listed first: see `readWithEtag`.
 */
export function listStored(): Promise<Stored[]> {
  return guarded('list the posts', async () => {
    const blobs = store();
    const listed = await blobs.list({ prefix: 'post/' });
    const found = await Promise.all(
      listed.blobs.map(async ({ key, etag }) => {
        const read = await blobs.getWithMetadata(key, { type: 'json' });
        return (
          read && {
            post: read.data as PostRecord,
            etag: read.etag || etag,
          }
        );
      })
    );
    return found.filter((stored): stored is Stored => Boolean(stored));
  });
}

/** Every record: drafts, pages and trash included. */
export function listPosts(): Promise<PostRecord[]> {
  return guarded('list the posts', readAll);
}

/**
 * The cover, else the first photo, else a YouTube picture, else the poster of
 * an uploaded clip.
 */
function thumbUrl({ cover, doc }: PostContent): string | null {
  if (cover) return mediaPath(cover.mediaId);
  const blocks = [...walk(doc.content)];
  for (const block of blocks) {
    if (block.type === 'photo') return mediaPath(block.attrs.mediaId);
  }
  for (const block of blocks) {
    if (block.type === 'embed' && block.attrs.provider === 'youtube') {
      return youtubeThumbnail(block.attrs.id);
    }
  }
  const cloud = cloudinaryConfig()?.cloudName;
  for (const block of blocks) {
    if (block.type === 'video' && cloud) {
      return posterUrl(cloud, block.attrs.publicId);
    }
  }
  return null;
}

/** What listings show of `content`, filed under this address and date. */
function entryOf(
  post: PostRecord,
  content: PostContent,
  slug: string,
  publishedAt: string
): IndexEntry {
  return {
    id: post.id,
    kind: post.kind,
    slug,
    title: content.title,
    publishedAt,
    // What the public is told: draft saves move the record's own date.
    updatedAt: post.modifiedAt ?? publishedAt,
    author: post.author,
    section: content.section,
    event: content.event,
    featured: content.featured,
    tags: content.tags,
    summary: summaryOf(content),
    cover: content.cover,
    text: docText(content.doc),
    thumbUrl: thumbUrl(content),
  };
}

/** The draft as a listing entry, for the preview: what publishing would make. */
export function draftEntry(post: PostRecord): IndexEntry {
  return entryOf(
    post,
    post.draft,
    post.slug || createSlug(post.draft.title) || 'post',
    post.publishedAt ?? new Date().toISOString()
  );
}

function indexEntries(records: PostRecord[]): IndexEntry[] {
  return records
    .flatMap((post) => {
      const { published, slug, publishedAt } = post;
      if (!published || !slug || !publishedAt || post.trashedAt) return [];
      return [entryOf(post, published, slug, publishedAt)];
    })
    .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
}

/**
 * Write the index from the records. The index etag is taken before the records
 * are read, so a rebuild that another one has overtaken is refused and starts
 * over instead of putting its older list back.
 */
export function rebuildIndex(): Promise<IndexEntry[]> {
  return guarded('rebuild the post index', async () => {
    for (let attempt = 0; attempt < INDEX_ATTEMPTS; attempt++) {
      const current = await readWithEtag<IndexEntry[]>(INDEX);
      const entries = indexEntries(await readAll());
      const written = await writeIf(
        INDEX,
        entries,
        current ? { onlyIfMatch: current.etag } : { onlyIfNew: true }
      );
      if (written !== null) return entries;
    }
    throw new ContentUnavailable('The post index kept changing');
  });
}

/** Published posts and pages that are not in the trash, newest first. */
export function readIndex(): Promise<IndexEntry[]> {
  return guarded('read the post index', async () => {
    const index: IndexEntry[] | null = await store().get(INDEX, {
      type: 'json',
    });
    return index ?? rebuildIndex();
  });
}
