import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { PostContent, PostRecord } from '../types';

// An in-memory stand-in for the one Blobs store, with the behaviour of
// @netlify/blobs 11 that matters here: `onlyIfNew` / `onlyIfMatch` are
// honoured, an empty `onlyIfMatch` is no condition at all, and a refused write
// answers `{ modified: false }`.
const fake = vi.hoisted(() => {
  const data = new Map<string, { body: string; etag: string }>();
  let version = 0;
  const state = {
    /** Every call rejects, as when Blobs is down. */
    down: false,
    /** The local Blobs server sends no etag with a read, only with a list. */
    readsWithoutEtag: false,
    /** The client's answer to a conditional write the server failed. */
    conditionalWritesFail: false,
    /** Keys (by prefix) whose writes or deletes reject. */
    broken: '',
    /** Keys (by prefix) whose conditional writes are refused every time. */
    refusing: '',
  };

  const check = () => {
    if (state.down) throw new Error('Blobs is down');
  };
  const read = (key: string) => {
    const found = data.get(key);
    return found ? JSON.parse(found.body) : null;
  };

  const store = {
    get: vi.fn(async (key: string) => {
      check();
      return read(key);
    }),
    getWithMetadata: vi.fn(async (key: string) => {
      check();
      const found = data.get(key);
      if (!found) return null;
      return {
        data: read(key),
        etag: state.readsWithoutEtag ? undefined : found.etag,
        metadata: {},
      };
    }),
    setJSON: vi.fn(
      async (
        key: string,
        value: unknown,
        options: { onlyIfNew?: boolean; onlyIfMatch?: string } = {}
      ) => {
        check();
        const conditional = Boolean(options.onlyIfNew || options.onlyIfMatch);
        if (conditional && state.conditionalWritesFail) {
          return { modified: true, etag: '' };
        }
        if (state.broken && key.startsWith(state.broken)) {
          throw new Error('write failed');
        }
        if (conditional && state.refusing && key.startsWith(state.refusing)) {
          return { modified: false };
        }
        const current = data.get(key);
        if (options.onlyIfNew && current) return { modified: false };
        if (options.onlyIfMatch && current?.etag !== options.onlyIfMatch) {
          return { modified: false };
        }
        const etag = `"${++version}"`;
        data.set(key, { body: JSON.stringify(value), etag });
        return { modified: true, etag };
      }
    ),
    list: vi.fn(async ({ prefix = '' }: { prefix?: string } = {}) => {
      check();
      return {
        blobs: [...data]
          .filter(([key]) => key.startsWith(prefix))
          .map(([key, { etag }]) => ({ key, etag })),
        directories: [],
      };
    }),
    delete: vi.fn(async (key: string) => {
      check();
      if (state.broken && key.startsWith(state.broken)) {
        throw new Error('delete failed');
      }
      data.delete(key);
    }),
  };

  return { data, state, store, read };
});

vi.mock('@netlify/blobs', () => ({
  getStore: vi.fn(() => fake.store),
}));

import { getStore } from '@netlify/blobs';
import {
  ContentUnavailable,
  createPost,
  discardDraft,
  draftEntry,
  getPost,
  listPosts,
  listStored,
  listVersions,
  publishPost,
  purgeOldTrash,
  readIndex,
  rebuildIndex,
  restorePost,
  restoreVersion,
  savePost,
  trashPost,
  unpublishPost,
  type Stored,
} from '../store';

const MEDIA = 'a'.repeat(32);

const content = (over: Partial<PostContent> = {}): PostContent => ({
  title: 'New Decks In',
  doc: {
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Come look.' }] },
    ],
  },
  section: 'shop-news',
  event: false,
  featured: false,
  tags: [],
  summary: '',
  cover: null,
  ...over,
});

async function create(
  id: string,
  over: Partial<PostContent> = {},
  extra: { kind?: 'post' | 'page'; slug?: string } = {}
): Promise<Stored> {
  const made = await createPost({
    id,
    kind: extra.kind ?? 'post',
    slug: extra.slug,
    author: 'Ty',
    content: content(over),
  });
  if (!made) throw new Error(`${id} exists`);
  return made;
}

async function publish(id: string, etag: string, at?: string) {
  const result = await publishPost(id, etag, at);
  if (!result.ok) throw new Error(result.reason);
  return result;
}

const createAndPublish = async (
  id: string,
  over: Partial<PostContent> = {},
  extra: { kind?: 'post' | 'page'; slug?: string } = {},
  at?: string
) => publish(id, (await create(id, over, extra)).etag, at);

/** Save a change to the draft and give back the new etag. */
async function edit(id: string, change: (post: PostRecord) => PostRecord) {
  const { post, etag } = (await getPost(id))!;
  const saved = await savePost(change(post), etag);
  if (!saved.ok) throw new Error(saved.reason);
  return saved.etag;
}

const retitle = (id: string, title: string) =>
  edit(id, (post) => ({ ...post, draft: { ...post.draft, title } }));

/** Run `interfere` once, between a read of `key` and its caller getting it. */
function afterReading(key: string, interfere: () => Promise<unknown>) {
  const real = fake.store.get.getMockImplementation()!;
  fake.store.get.mockImplementation(async (wanted: string) => {
    const value = await real(wanted);
    if (wanted === key) {
      fake.store.get.mockImplementation(real);
      await interfere();
    }
    return value;
  });
}

const indexIds = () =>
  (fake.read('index') as { id: string }[]).map((entry) => entry.id).sort();

const versions = (id: string) =>
  [...fake.data.keys()]
    .filter((key) => key.startsWith(`version/${id}/`))
    .sort();

beforeEach(() => {
  fake.data.clear();
  Object.assign(fake.state, {
    down: false,
    readsWithoutEtag: false,
    conditionalWritesFail: false,
    broken: '',
    refusing: '',
  });
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-01T10:00:00.000Z'));
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const later = (minutes = 1) =>
  vi.setSystemTime(new Date(Date.now() + minutes * 60_000));

describe('createPost', () => {
  it('saves a draft that is not published', async () => {
    const made = await createPost({
      kind: 'post',
      author: 'Ty',
      content: content(),
    });

    expect(made!.post).toEqual({
      id: expect.stringMatching(/^[\w-]+$/),
      kind: 'post',
      slug: null,
      draft: content(),
      published: null,
      author: 'Ty',
      publishedAt: null,
      updatedAt: '2026-12-01T10:00:00.000Z',
      trashedAt: null,
    });
    expect(await getPost(made!.post.id)).toEqual(made);
    expect(getStore).toHaveBeenCalledWith({
      name: 'posts',
      consistency: 'strong',
    });
  });

  it('returns null when the id exists, and keeps the first post', async () => {
    await create('wp-1', { title: 'First' });

    const second = await createPost({
      id: 'wp-1',
      kind: 'post',
      author: 'Ty',
      content: content({ title: 'Second' }),
    });

    expect(second).toBeNull();
    expect((await getPost('wp-1'))!.post.draft.title).toBe('First');
  });

  it('refuses an id that would change the key it is stored under', async () => {
    await expect(create('a/../index')).rejects.toThrow('Invalid post id');
    expect(fake.data.size).toBe(0);
  });
});

describe('getPost', () => {
  it('returns null for a post that is not there', async () => {
    expect(await getPost('nope')).toBeNull();
    expect(await getPost('a/../index')).toBeNull();
  });

  it('gets an etag that saves where reads carry none', async () => {
    await create('p1');
    fake.state.readsWithoutEtag = true;

    const found = (await getPost('p1'))!;

    expect((await savePost(found.post, found.etag)).ok).toBe(true);
  });
});

describe('savePost', () => {
  it('saves and returns a new etag', async () => {
    const { post, etag } = await create('p1');
    later();

    const saved = await savePost(
      { ...post, draft: content({ title: 'Edited' }) },
      etag
    );

    expect(saved.ok).toBe(true);
    const now = (await getPost('p1'))!;
    expect(saved).toEqual({ ok: true, etag: now.etag });
    expect(now.etag).not.toBe(etag);
    expect(now.post.draft.title).toBe('Edited');
    expect(now.post.updatedAt).toBe('2026-12-01T10:01:00.000Z');
  });

  it('refuses a stale etag and leaves the record', async () => {
    const { post, etag } = await create('p1');
    await retitle('p1', 'From the phone');

    const saved = await savePost(
      { ...post, draft: content({ title: 'From an old tab' }) },
      etag
    );

    expect(saved).toEqual({ ok: false, reason: 'conflict' });
    expect((await getPost('p1'))!.post.draft.title).toBe('From the phone');
  });

  it('refuses an empty etag, which the client would write unconditionally', async () => {
    const { post } = await create('p1');

    const saved = await savePost(
      { ...post, draft: content({ title: 'Blind' }) },
      ''
    );

    expect(saved).toEqual({ ok: false, reason: 'conflict' });
    expect((await getPost('p1'))!.post.draft.title).toBe('New Decks In');
  });
});

describe('publishPost', () => {
  it('copies the draft and makes the slug from the title', async () => {
    const result = await createAndPublish('p1');

    expect(result.post.slug).toBe('new-decks-in');
    expect(result.post.published).toEqual(content());
    expect(result.post.publishedAt).toBe('2026-12-01T10:00:00.000Z');
    expect(result.indexed).toBe(true);
    expect(await getPost('p1')).toEqual({
      post: result.post,
      etag: result.etag,
    });
  });

  it('numbers the slug of a second and third post with one title', async () => {
    await createAndPublish('p1');

    expect((await createAndPublish('p2')).post.slug).toBe('new-decks-in-2');
    expect((await createAndPublish('p3')).post.slug).toBe('new-decks-in-3');
  });

  it('falls back to "post" for a title with no letters or numbers', async () => {
    const result = await createAndPublish('p1', { title: '!!!' });

    expect(result.post.slug).toBe('post');
  });

  it('keeps the slug when the title changes', async () => {
    await createAndPublish('p1');

    const result = await publish('p1', await retitle('p1', 'Other Title'));

    expect(result.post.slug).toBe('new-decks-in');
    expect(result.post.published!.title).toBe('Other Title');
  });

  it('keeps a slug the record already has', async () => {
    const result = await createAndPublish('wp-1', {}, { slug: 'old-wp-url' });

    expect(result.post.slug).toBe('old-wp-url');
  });

  it('numbers a slug the record already has if another post took it', async () => {
    await createAndPublish('wp-1', {}, { slug: 'sale' });

    const result = await createAndPublish('wp-2', {}, { slug: 'sale' });

    expect(result.post.slug).toBe('sale-2');
  });

  it('lets a post and a page share a slug', async () => {
    await createAndPublish('p1');

    const page = await createAndPublish('p2', {}, { kind: 'page' });

    expect(page.post.slug).toBe('new-decks-in');
  });

  it('keeps the dates it is given, until it is published again', async () => {
    const made = await create('old');
    const first = await publishPost(
      'old',
      made.etag,
      '2019-03-01T12:00:00-05:00',
      '2019-04-02T12:00:00-05:00'
    );
    if (!first.ok) throw new Error(first.reason);
    expect((await readIndex())[0]).toMatchObject({
      publishedAt: '2019-03-01T17:00:00.000Z',
      updatedAt: '2019-04-02T17:00:00.000Z',
    });

    const again = await publish('old', first.etag);

    expect(again.post.modifiedAt).toBe(again.post.updatedAt);
    expect(again.post.modifiedAt).not.toBe('2019-04-02T17:00:00.000Z');
  });

  it('keeps publishedAt on republish', async () => {
    await createAndPublish('p1');
    later();

    const result = await publish(
      'p1',
      await retitle('p1', 'Again'),
      '2020-01-01T00:00:00Z'
    );

    expect(result.post.publishedAt).toBe('2026-12-01T10:00:00.000Z');
    expect(result.post.updatedAt).toBe('2026-12-01T10:01:00.000Z');
  });

  it('dates a first publish with the given time, in UTC', async () => {
    const result = await createAndPublish(
      'wp-1',
      {},
      {},
      '2019-03-01T10:00:00-07:00'
    );

    expect(result.post.publishedAt).toBe('2019-03-01T17:00:00.000Z');
  });

  it('refuses a stale etag and writes nothing', async () => {
    const first = await createAndPublish('p1');
    await retitle('p1', 'Newer draft');
    const before = [...fake.data];

    const result = await publishPost('p1', first.etag);

    expect(result).toEqual({ ok: false, reason: 'conflict' });
    expect([...fake.data]).toEqual(before);
  });

  it('reports a conflict when the post changes while it is publishing', async () => {
    const { etag } = await create('p1');
    fake.store.list.mockImplementationOnce(async () => {
      const { post } = (await getPost('p1'))!;
      await savePost({ ...post, draft: content({ title: 'Raced' }) }, etag);
      return { blobs: [], directories: [] };
    });

    const result = await publishPost('p1', etag);

    expect(result).toEqual({ ok: false, reason: 'conflict' });
    expect((await getPost('p1'))!.post.published).toBeNull();
  });

  it('reports a post that is not there', async () => {
    expect(await publishPost('nope', '"1"')).toEqual({
      ok: false,
      reason: 'missing',
    });
  });

  it('keeps the content it replaces as a version', async () => {
    await createAndPublish('p1', { title: 'One' });
    expect(versions('p1')).toEqual([]);
    later();

    await publish('p1', await retitle('p1', 'Two'));

    expect(versions('p1')).toEqual(['version/p1/2026-12-01T10:01:00.000Z']);
    expect(fake.read(versions('p1')[0])).toEqual(content({ title: 'One' }));
  });

  it('keeps no version of content that is published again unchanged', async () => {
    const first = (await publishPost('p1', (await create('p1')).etag)) as {
      etag: string;
    };

    for (let i = 0, etag = first.etag; i < 3; i++) {
      etag = ((await publishPost('p1', etag)) as { etag: string }).etag;
    }

    expect(versions('p1')).toEqual([]);
  });

  it('keeps only the newest 10 versions of each post', async () => {
    await createAndPublish('p1', { title: 'v0' });
    await createAndPublish('p2');
    await publish('p2', await retitle('p2', 'w1'));

    for (let i = 1; i <= 12; i++) {
      later();
      await publish('p1', await retitle('p1', `v${i}`));
    }

    expect(versions('p1').map((key) => fake.read(key).title)).toEqual(
      [2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((i) => `v${i}`)
    );
    expect(versions('p2')).toHaveLength(1);
  });

  it('leaves the live post alone when the version cannot be kept', async () => {
    await createAndPublish('p1', { title: 'One' });
    const etag = await retitle('p1', 'Two');
    fake.state.broken = 'version/';

    await expect(publishPost('p1', etag)).rejects.toThrow(ContentUnavailable);
    expect((await getPost('p1'))!.post.published!.title).toBe('One');
  });

  it('still succeeds when old versions cannot be pruned', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    await createAndPublish('p1');
    for (let i = 1; i <= 10; i++) {
      later();
      await publish('p1', await retitle('p1', `v${i}`));
    }
    later();
    const etag = await retitle('p1', 'last');
    fake.store.delete.mockRejectedValueOnce(new Error('delete failed'));

    const result = await publishPost('p1', etag);

    expect(result.ok).toBe(true);
    expect(logged).toHaveBeenCalled();
  });

  it('succeeds with the new etag when the index cannot be written', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { etag } = await create('p1');
    fake.state.broken = 'index';

    const result = await publish('p1', etag);

    expect(result.indexed).toBe(false);
    expect(logged).toHaveBeenCalled();
    expect((await savePost(result.post, result.etag)).ok).toBe(true);

    fake.state.broken = '';
    expect((await rebuildIndex()).map((entry) => entry.id)).toEqual(['p1']);
  });
});

describe('a conditional write the server failed', () => {
  // The client answers `{ modified: true, etag: '' }` for any status but 412.
  it('is an error from createPost, savePost and publishPost', async () => {
    const { post, etag } = await create('p1');
    fake.state.conditionalWritesFail = true;

    await expect(create('p2')).rejects.toThrow(ContentUnavailable);
    await expect(savePost(post, etag)).rejects.toThrow(ContentUnavailable);
    await expect(publishPost('p1', etag)).rejects.toThrow(ContentUnavailable);
  });
});

describe('the index', () => {
  it('lists published posts and pages that are not trashed, newest first', async () => {
    await createAndPublish('old', { title: 'Old' }, {}, '2025-01-01T00:00:00Z');
    await createAndPublish('new', { title: 'New' });
    await createAndPublish('legal', { title: 'Returns' }, { kind: 'page' });
    await createAndPublish('gone', { title: 'Gone' });
    await edit('gone', (post) => ({
      ...post,
      trashedAt: new Date().toISOString(),
    }));
    await create('draft', { title: 'Draft' });

    const index = await rebuildIndex();

    expect(index.map((entry) => [entry.id, entry.kind])).toEqual(
      expect.arrayContaining([
        ['new', 'post'],
        ['legal', 'page'],
        ['old', 'post'],
      ])
    );
    expect(index).toHaveLength(3);
    expect(index[2].id).toBe('old');
    expect(await readIndex()).toEqual(index);
  });

  it('carries what a listing needs, from the published content', async () => {
    const published = {
      title: 'Video Night',
      section: 'classic-vid' as const,
      event: true,
      featured: true,
      tags: [{ name: 'Jam', slug: 'jam' }],
      summary: 'Bring a friend.',
      cover: { mediaId: MEDIA, width: 800, height: 600 },
    };
    await createAndPublish('p1', published);
    await retitle('p1', 'Unpublished change');

    const [entry] = await rebuildIndex();

    expect(entry).toEqual({
      id: 'p1',
      kind: 'post',
      slug: 'video-night',
      publishedAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-01T10:00:00.000Z',
      author: 'Ty',
      ...published,
      text: 'Come look.',
      thumbUrl: `/media/${MEDIA}`,
    });
  });

  it('takes a thumbnail from the first photo, ahead of any video', async () => {
    const photo = (mediaId: string) => ({
      type: 'photo' as const,
      attrs: { mediaId, width: 10, height: 10, alt: '', caption: '' },
    });
    await createAndPublish('p1', {
      doc: {
        type: 'doc',
        content: [
          { type: 'embed', attrs: { provider: 'youtube', id: 'abc123' } },
          { type: 'blockquote', content: [photo('b'.repeat(32))] },
          photo('c'.repeat(32)),
        ],
      },
    });

    expect((await rebuildIndex())[0].thumbUrl).toBe(`/media/${'b'.repeat(32)}`);
  });

  it('takes a thumbnail from the first YouTube embed when there is no cover', async () => {
    await createAndPublish('p1', {
      doc: {
        type: 'doc',
        content: [
          { type: 'embed', attrs: { provider: 'vimeo', id: '12345' } },
          {
            type: 'blockquote',
            content: [
              { type: 'embed', attrs: { provider: 'youtube', id: 'abc123' } },
            ],
          },
          { type: 'embed', attrs: { provider: 'youtube', id: 'second' } },
        ],
      },
    });
    await createAndPublish('p2', { title: 'Plain' });

    const thumbs = Object.fromEntries(
      (await rebuildIndex()).map((entry) => [entry.id, entry.thumbUrl])
    );

    expect(thumbs).toEqual({
      p1: 'https://i.ytimg.com/vi/abc123/hqdefault.jpg',
      p2: null,
    });
  });

  describe('the thumbnail of a post with an uploaded clip', () => {
    const clip = (publicId: string) => ({
      type: 'video' as const,
      attrs: { publicId, width: 720, height: 1280 },
    });
    const thumbs = async () =>
      Object.fromEntries(
        (await rebuildIndex()).map((entry) => [entry.id, entry.thumbUrl])
      );

    beforeEach(() => {
      vi.stubEnv('CLOUDINARY_CLOUD_NAME', 'demo');
      vi.stubEnv('CLOUDINARY_API_KEY', 'key');
      vi.stubEnv('CLOUDINARY_API_SECRET', 'shhh');
    });
    afterEach(() => {
      vi.unstubAllEnvs();
    });

    it('is the poster of the first one', async () => {
      await createAndPublish('p1', {
        doc: {
          type: 'doc',
          content: [
            { type: 'blockquote', content: [clip('posts/first')] },
            clip('posts/second'),
          ],
        },
      });

      expect(await thumbs()).toEqual({
        p1: 'https://res.cloudinary.com/demo/video/private/so_0,c_limit,w_1280,h_1280,q_auto/posts/first.jpg',
      });
    });

    it('gives way to a cover and to a YouTube picture', async () => {
      await createAndPublish('p1', {
        cover: { mediaId: MEDIA, width: 1200, height: 800 },
        doc: { type: 'doc', content: [clip('posts/a')] },
      });
      await createAndPublish('p2', {
        title: 'Both',
        doc: {
          type: 'doc',
          content: [
            clip('posts/a'),
            { type: 'embed', attrs: { provider: 'youtube', id: 'abc123' } },
          ],
        },
      });

      expect(await thumbs()).toEqual({
        p1: `/media/${MEDIA}`,
        p2: 'https://i.ytimg.com/vi/abc123/hqdefault.jpg',
      });
    });

    it('is nothing without Cloudinary', async () => {
      vi.stubEnv('CLOUDINARY_CLOUD_NAME', '');
      await createAndPublish('p1', {
        doc: { type: 'doc', content: [clip('posts/a')] },
      });

      expect(await thumbs()).toEqual({ p1: null });
    });
  });

  it('is rebuilt when the key is missing', async () => {
    await createAndPublish('p1');
    fake.data.delete('index');

    expect((await readIndex()).map((entry) => entry.id)).toEqual(['p1']);
    expect(fake.data.has('index')).toBe(true);
  });

  it('is empty for an empty store', async () => {
    expect(await readIndex()).toEqual([]);
  });

  it('keeps a post published while a slower rebuild was running', async () => {
    await createAndPublish('a', { title: 'A' });
    const b = await create('b', { title: 'B' });
    // The slow rebuild has read B as a draft when B is published.
    afterReading('post/b', () => publish('b', b.etag));

    const entries = await rebuildIndex();

    expect(entries.map((entry) => entry.id).sort()).toEqual(['a', 'b']);
    expect(indexIds()).toEqual(['a', 'b']);
  });

  it('keeps it too when the slower rebuild found no index', async () => {
    await createAndPublish('a', { title: 'A' });
    const b = await create('b', { title: 'B' });
    fake.data.delete('index');
    afterReading('post/b', () => publish('b', b.etag));

    await readIndex();

    expect(indexIds()).toEqual(['a', 'b']);
  });

  it('is replaced where reads carry no etag', async () => {
    await createAndPublish('a', { title: 'A' });
    fake.state.readsWithoutEtag = true;

    const result = await createAndPublish('b', { title: 'B' });

    expect(result.indexed).toBe(true);
    expect(indexIds()).toEqual(['a', 'b']);
  });

  it('gives up on an index that keeps changing', async () => {
    await createAndPublish('a');
    fake.state.refusing = 'index';
    fake.store.setJSON.mockClear();

    await expect(rebuildIndex()).rejects.toThrow(ContentUnavailable);
    expect(fake.store.setJSON).toHaveBeenCalledTimes(5);
  });
});

describe('when the store cannot be reached', () => {
  it('rejects with ContentUnavailable', async () => {
    const { post, etag } = await create('p1');
    fake.state.down = true;

    await expect(getPost('p1')).rejects.toThrow(ContentUnavailable);
    await expect(readIndex()).rejects.toThrow(ContentUnavailable);
    await expect(listPosts()).rejects.toThrow(ContentUnavailable);
    await expect(rebuildIndex()).rejects.toThrow(ContentUnavailable);
    await expect(create('p2')).rejects.toThrow(ContentUnavailable);
    await expect(savePost(post, etag)).rejects.toThrow(ContentUnavailable);
    await expect(publishPost('p1', etag)).rejects.toThrow(ContentUnavailable);
  });

  it('includes a store that is not configured', async () => {
    vi.mocked(getStore).mockImplementationOnce(() => {
      throw new Error('MissingBlobsEnvironmentError');
    });

    await expect(readIndex()).rejects.toThrow(ContentUnavailable);
  });
});

/** The etag the record has now. */
const etagOf = async (id: string) => (await getPost(id))!.etag;
const recordOf = async (id: string) => (await getPost(id))!.post;

async function ok<T extends { ok: boolean }>(
  result: Promise<T>
): Promise<Extract<T, { ok: true }>> {
  const value = await result;
  expect(value.ok).toBe(true);
  return value as Extract<T, { ok: true }>;
}

describe('the public modified date', () => {
  const modified = async () => (await readIndex())[0].updatedAt;

  it('is not moved by saving a draft, and is moved by publishing', async () => {
    await createAndPublish('p1');
    later();
    await retitle('p1', 'Not live yet');
    await rebuildIndex();

    expect((await recordOf('p1')).updatedAt).toBe('2026-12-01T10:01:00.000Z');
    expect(await modified()).toBe('2026-12-01T10:00:00.000Z');

    later();
    await publish('p1', await etagOf('p1'));

    expect(await modified()).toBe('2026-12-01T10:02:00.000Z');
  });

  it('is the publish date for a record that does not carry one', async () => {
    await createAndPublish('p1', {}, {}, '2025-01-01T00:00:00Z');
    later();
    await edit('p1', (post) => ({ ...post, modifiedAt: undefined }));
    await rebuildIndex();

    expect(await modified()).toBe('2025-01-01T00:00:00.000Z');
  });
});

describe('draftEntry, for the preview', () => {
  it('lists a never published draft as it would be if published now', async () => {
    const { post } = await create('p1', { title: 'New Decks In' });

    expect(draftEntry(post)).toMatchObject({
      id: 'p1',
      slug: 'new-decks-in',
      title: 'New Decks In',
      publishedAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-01T10:00:00.000Z',
      summary: 'Come look.',
      text: 'Come look.',
      author: 'Ty',
    });
  });

  it('shows the draft of a published post, with its address and date', async () => {
    await createAndPublish('p1');
    later();
    await retitle('p1', 'Not live yet');

    expect(draftEntry(await recordOf('p1'))).toMatchObject({
      slug: 'new-decks-in',
      title: 'Not live yet',
      publishedAt: '2026-12-01T10:00:00.000Z',
    });
  });

  it('has an address for a draft without a title', async () => {
    const { post } = await create('p1', { title: '' });

    expect(draftEntry(post).slug).toBe('post');
  });
});

describe('unpublishPost', () => {
  it('takes the post off the site and keeps its address and date', async () => {
    const first = await createAndPublish('p1');
    later();

    const result = await ok(unpublishPost('p1', first.etag));

    expect(result).toEqual({
      ok: true,
      etag: await etagOf('p1'),
      indexed: true,
    });
    expect(await recordOf('p1')).toMatchObject({
      published: null,
      draft: content(),
      slug: 'new-decks-in',
      publishedAt: '2026-12-01T10:00:00.000Z',
      trashedAt: null,
    });
    expect(await readIndex()).toEqual([]);
  });

  it('keeps the live content as a version when the draft has moved on', async () => {
    await createAndPublish('p1', { title: 'Live' });
    later();

    await ok(unpublishPost('p1', await retitle('p1', 'Draft')));

    expect(versions('p1').map((key) => fake.read(key).title)).toEqual(['Live']);
  });

  it('keeps the address when published again', async () => {
    const first = await createAndPublish('p1');
    await ok(unpublishPost('p1', first.etag));
    later();

    const again = await publish('p1', await retitle('p1', 'Renamed'));

    expect(again.post.slug).toBe('new-decks-in');
    expect(again.post.publishedAt).toBe('2026-12-01T10:00:00.000Z');
  });

  it('says the list is behind when the index cannot be written', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const first = await createAndPublish('p1');
    fake.state.broken = 'index';

    const result = await ok(unpublishPost('p1', first.etag));

    expect(result.indexed).toBe(false);
    expect((await recordOf('p1')).published).toBeNull();
  });

  it('leaves the post live when its version cannot be kept', async () => {
    const first = await createAndPublish('p1');
    fake.state.broken = 'version/';

    await expect(unpublishPost('p1', first.etag)).rejects.toThrow(
      ContentUnavailable
    );
    expect((await recordOf('p1')).published).not.toBeNull();
  });
});

describe('trashPost and restorePost', () => {
  it('trashes and unpublishes', async () => {
    const first = await createAndPublish('p1');
    later();

    const result = await ok(trashPost('p1', first.etag));

    expect(result.indexed).toBe(true);
    expect(await recordOf('p1')).toMatchObject({
      published: null,
      trashedAt: '2026-12-01T10:01:00.000Z',
      slug: 'new-decks-in',
      publishedAt: '2026-12-01T10:00:00.000Z',
    });
    expect(await readIndex()).toEqual([]);
    expect(versions('p1')).toHaveLength(1);
  });

  it('does not restart the 30 days of a post already in the trash', async () => {
    await ok(trashPost('p1', (await create('p1')).etag));
    later();

    await ok(trashPost('p1', await etagOf('p1')));

    expect((await recordOf('p1')).trashedAt).toBe('2026-12-01T10:00:00.000Z');
  });

  it('brings a post back as a draft', async () => {
    const first = await createAndPublish('p1');
    await ok(trashPost('p1', first.etag));

    const result = await ok(restorePost('p1', await etagOf('p1')));

    expect(result.etag).toBe(await etagOf('p1'));
    expect(await recordOf('p1')).toMatchObject({
      published: null,
      trashedAt: null,
      draft: content(),
    });
    expect(await readIndex()).toEqual([]);
  });

  it('does not unpublish a post that is not in the trash', async () => {
    const first = await createAndPublish('p1');

    expect(await restorePost('p1', first.etag)).toEqual({
      ok: false,
      reason: 'missing',
    });
    expect((await recordOf('p1')).published).not.toBeNull();
  });
});

describe('discardDraft', () => {
  it('sets the draft back to what is published', async () => {
    await createAndPublish('p1', { title: 'Live' });
    const etag = await retitle('p1', 'Half typed');

    const result = await ok(discardDraft('p1', etag));

    expect(result.etag).toBe(await etagOf('p1'));
    expect((await recordOf('p1')).draft).toEqual(content({ title: 'Live' }));
  });

  it('leaves a draft that was never published', async () => {
    const made = await create('p1');

    expect(await discardDraft('p1', made.etag)).toEqual({
      ok: false,
      reason: 'missing',
    });
    expect((await recordOf('p1')).draft).toEqual(content());
  });
});

describe('versions', () => {
  /** Published as One, Two, Three: One and Two are kept. */
  async function threeTimes() {
    await createAndPublish('p1', { title: 'One' });
    later();
    await publish('p1', await retitle('p1', 'Two'));
    later();
    await publish('p1', await retitle('p1', 'Three'));
  }

  it('lists them newest first', async () => {
    await threeTimes();

    expect(await listVersions('p1')).toEqual([
      { at: '2026-12-01T10:02:00.000Z', title: 'Two' },
      { at: '2026-12-01T10:01:00.000Z', title: 'One' },
    ]);
    expect(await listVersions('p2')).toEqual([]);
    expect(await listVersions('a/../index')).toEqual([]);
  });

  it('restores one into the draft and leaves the live post', async () => {
    await threeTimes();

    const result = await ok(
      restoreVersion('p1', '2026-12-01T10:01:00.000Z', await etagOf('p1'))
    );

    expect(result.etag).toBe(await etagOf('p1'));
    expect((await recordOf('p1')).draft.title).toBe('One');
    expect((await recordOf('p1')).published!.title).toBe('Three');
  });

  it.each(['2000-01-01T00:00:00.000Z', '../../post/p2', ''])(
    'has no version %j',
    async (at) => {
      await threeTimes();

      expect(await restoreVersion('p1', at, await etagOf('p1'))).toEqual({
        ok: false,
        reason: 'missing',
      });
      expect((await recordOf('p1')).draft.title).toBe('Three');
    }
  );
});

describe('the changes to a record', () => {
  const changes = {
    unpublishPost: (id: string, etag: string) => unpublishPost(id, etag),
    trashPost: (id: string, etag: string) => trashPost(id, etag),
    restorePost: (id: string, etag: string) => restorePost(id, etag),
    discardDraft: (id: string, etag: string) => discardDraft(id, etag),
    restoreVersion: (id: string, etag: string) =>
      restoreVersion(id, '2026-12-01T10:00:00.000Z', etag),
  };

  describe.each(Object.entries(changes))('%s', (_, change) => {
    it('refuses a stale etag and writes nothing', async () => {
      const first = await createAndPublish('p1');
      await retitle('p1', 'Newer');
      const before = [...fake.data];

      expect(await change('p1', first.etag)).toEqual({
        ok: false,
        reason: 'conflict',
      });
      expect([...fake.data]).toEqual(before);
    });

    it('reports a post that is not there', async () => {
      expect(await change('nope', '"1"')).toEqual({
        ok: false,
        reason: 'missing',
      });
    });
  });
});

describe('purgeOldTrash', () => {
  const trash = async (id: string, extra: { kind?: 'post' | 'page' } = {}) => {
    await createAndPublish(id, { title: id }, extra);
    await ok(trashPost(id, await etagOf(id)));
  };
  const DAY = 24 * 60;

  it('deletes a draft nothing was written in, after 30 days', async () => {
    const blank = {
      title: ' ',
      doc: { type: 'doc' as const, content: [{ type: 'paragraph' as const }] },
    };
    await create('old', blank);
    await create('page', blank, { kind: 'page' });
    await create('named', { ...blank, title: 'Named' });
    later(29 * DAY);
    await create('recent', blank);
    later(2 * DAY);

    expect(await purgeOldTrash()).toBe(1);

    expect((await listPosts()).map((post) => post.id).sort()).toEqual([
      'named',
      'page',
      'recent',
    ]);
  });

  it('deletes posts and their versions after 30 days', async () => {
    await trash('old');
    later(2 * DAY);
    await trash('recent');
    await createAndPublish('live', { title: 'live' });
    later(29 * DAY);

    expect(await purgeOldTrash()).toBe(1);

    expect((await listPosts()).map((post) => post.id).sort()).toEqual([
      'live',
      'recent',
    ]);
    expect(versions('old')).toEqual([]);
    expect(versions('recent')).toHaveLength(1);
  });

  it('keeps legal pages and what an import would bring back', async () => {
    await trash('legal', { kind: 'page' });
    await trash('wp-7');

    expect(await purgeOldTrash(new Date('2027-06-01T00:00:00Z'))).toBe(0);

    expect(await listPosts()).toHaveLength(2);
  });
});

describe('listStored', () => {
  it('gives each record with an etag it can be saved with', async () => {
    fake.state.readsWithoutEtag = true;
    await createPost({
      id: 'listed',
      kind: 'post',
      author: 'Ty',
      content: {
        title: 'Listed',
        doc: { type: 'doc', content: [] },
        section: 'shop-news',
        event: false,
        featured: false,
        tags: [],
        summary: '',
        cover: null,
      },
    });

    const stored = (await listStored()).find((s) => s.post.id === 'listed')!;

    expect(await savePost(stored.post, stored.etag)).toMatchObject({
      ok: true,
    });
    fake.state.readsWithoutEtag = false;
  });
});
