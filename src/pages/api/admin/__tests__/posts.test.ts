// @vitest-environment node
/**
 * The post actions (plan 259): the real routes, store and session check, over
 * an in-memory Blobs store.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const fake = vi.hoisted(() => {
  const data = new Map<string, { body: string; etag: string }>();
  const images = new Map<string, ArrayBuffer>();
  let version = 0;
  const state = {
    down: false,
    /** How many writes of the index still fail. */
    indexFailures: 0,
  };
  const check = () => {
    if (state.down) throw new Error('Blobs is down');
  };
  const read = (key: string) => {
    const found = data.get(key);
    return found ? JSON.parse(found.body) : null;
  };
  const store = {
    get: async (key: string) => (check(), read(key)),
    getWithMetadata: async (key: string) => {
      check();
      const found = data.get(key);
      return found && { data: read(key), etag: found.etag };
    },
    setJSON: async (
      key: string,
      value: unknown,
      options: { onlyIfNew?: boolean; onlyIfMatch?: string } = {}
    ) => {
      check();
      if (key === 'index' && state.indexFailures > 0) {
        state.indexFailures--;
        throw new Error('write failed');
      }
      const current = data.get(key);
      if (options.onlyIfNew && current) return { modified: false };
      if (options.onlyIfMatch && current?.etag !== options.onlyIfMatch) {
        return { modified: false };
      }
      const etag = `"${++version}"`;
      data.set(key, { body: JSON.stringify(value), etag });
      return { modified: true, etag };
    },
    list: async ({ prefix = '' }: { prefix?: string } = {}) => (
      check(),
      {
        blobs: [...data]
          .filter(([key]) => key.startsWith(prefix))
          .map(([key, { etag }]) => ({ key, etag })),
      }
    ),
    delete: async (key: string) => (check(), void data.delete(key)),
    // The media store writes bytes, not JSON.
    set: async (key: string, value: ArrayBuffer) => (
      check(),
      void images.set(key, value)
    ),
  };
  return { data, images, state, store, read };
});

vi.mock('@netlify/blobs', () => ({ getStore: () => fake.store }));
vi.mock('@/lib/cache/cdnPurge', () => ({ purgePosts: vi.fn() }));
vi.mock('@/lib/admin/activityLog', () => ({ recordActivity: vi.fn() }));

import type { APIRoute } from 'astro';
import { recordActivity } from '@/lib/admin/activityLog';
import { issueSessionToken } from '@/lib/admin/auth';
import { purgePosts } from '@/lib/cache/cdnPurge';
import {
  createPost,
  getPost,
  publishPost,
  readIndex,
  savePost,
  trashPost,
} from '@/lib/posts/store';
import type { PostContent, PostRecord } from '@/lib/posts/types';
import { getBigCard } from '@/lib/posts/bigCard';
import { readSections } from '@/lib/posts/sectionStore';
import { POST as bigCard } from '../big-card';
import { POST as create } from '../post-create';
import { POST as sections } from '../post-sections';
import { POST as mediaUpload } from '../media-upload';
import { POST as discard } from '../post-discard';
import { POST as duplicate } from '../post-duplicate';
import { POST as publish } from '../post-publish';
import { POST as restore } from '../post-restore';
import { POST as save } from '../post-save';
import { POST as trash } from '../post-trash';
import { POST as unpublish } from '../post-unpublish';
import { POST as versionRestore } from '../post-version-restore';

const SECRET = 'test-secret';
const LIST = '/admin/content/posts';
const COVER = { mediaId: 'a'.repeat(32), width: 800, height: 600 };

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
  cover: COVER,
  ...over,
});

let token: string | undefined;

/** Signs in as an account, as the login route would. */
const signIn = (name = 'Tyler') => {
  token = issueSessionToken(SECRET, 3600, name);
};

function call(
  route: APIRoute,
  body?: BodyInit,
  { accept = 'application/json' }: { accept?: string } = {}
): Promise<Response> {
  return route({
    request: new Request('https://example.com/api/admin/post', {
      method: 'POST',
      headers: { origin: 'https://example.com', accept },
      body,
    }),
    cookies: { get: () => (token ? { value: token } : undefined) },
    redirect: (url: string) =>
      new Response(null, { status: 302, headers: { Location: url } }),
  } as unknown as Parameters<APIRoute>[0]) as Promise<Response>;
}

const json = (route: APIRoute, body?: unknown) =>
  call(route, body === undefined ? undefined : JSON.stringify(body));

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

/** A form action on the record as it is now. */
const act = async (
  route: APIRoute,
  id: string,
  fields: Record<string, string> = {},
  accept?: string
) =>
  call(route, form({ id, etag: (await getPost(id))!.etag, ...fields }), {
    accept,
  });

async function draft(
  id: string,
  over: Partial<PostContent> = {},
  kind: 'post' | 'page' = 'post'
) {
  return (await createPost({
    id,
    kind,
    author: 'Tyler',
    content: content(over),
  }))!;
}

async function live(
  id: string,
  over: Partial<PostContent> = {},
  kind: 'post' | 'page' = 'post'
) {
  const result = await publishPost(id, (await draft(id, over, kind)).etag);
  if (!result.ok) throw new Error(result.reason);
  return result;
}

async function retitle(id: string, title: string) {
  const { post, etag } = (await getPost(id))!;
  await savePost({ ...post, draft: { ...post.draft, title } }, etag);
}

const recordOf = async (id: string) => (await getPost(id))!.post;
const snapshot = () => [...fake.data];
const listed = async () => (await readIndex()).map((entry) => entry.id);

beforeEach(() => {
  vi.stubEnv('ADMIN_SECRET', SECRET);
  vi.stubEnv('ADMIN_ACCOUNTS', JSON.stringify({ Tyler: 'tyler-test' }));
  vi.stubEnv('ADMIN_PASSWORD', 'shared-test');
  fake.data.clear();
  Object.assign(fake.state, { down: false, indexFailures: 0 });
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  signIn();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const ROUTES = {
  'big-card': bigCard,
  'post-create': create,
  'post-save': save,
  'post-publish': publish,
  'post-discard': discard,
  'post-duplicate': duplicate,
  'post-unpublish': unpublish,
  'post-trash': trash,
  'post-restore': restore,
  'post-version-restore': versionRestore,
};
const FORMS = [
  publish,
  discard,
  duplicate,
  unpublish,
  trash,
  restore,
  versionRestore,
] as const;

describe('signed out', () => {
  it.each(Object.entries(ROUTES))('%s answers 401', async (_, route) => {
    const { etag } = await live('p1');
    const before = snapshot();
    token = undefined;

    const res = await call(route, form({ id: 'p1', etag }));

    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({ ok: false });
    expect(snapshot()).toEqual(before);
    expect(recordActivity).not.toHaveBeenCalled();
    expect(purgePosts).not.toHaveBeenCalled();
  });

  it('sends a plain form to the login page', async () => {
    token = undefined;

    const res = await call(publish, form({}), { accept: 'text/html' });

    expect(res.headers.get('Location')).toBe(`/admin/login?from=${LIST}`);
  });
});

describe('big-card', () => {
  const set = (id: string, on: boolean) =>
    call(bigCard, form({ id, on: on ? '1' : '0' }));

  /** Live since `at`, and ticked as posts were before there was one pick. */
  const ticked = async (id: string, at: string) =>
    publishPost(id, (await draft(id, { featured: true })).etag, at);

  it('moves from one post to the next, never on two', async () => {
    await live('a');
    await live('b');

    expect((await set('b', true)).status).toBe(200);
    expect((await set('a', true)).status).toBe(200);

    expect(await getBigCard()).toEqual({ id: 'a', next: null });
    expect(purgePosts).toHaveBeenCalledTimes(2);
    expect(recordActivity).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({
        summary: 'Made "New Decks In" the big card on home',
      })
    );
  });

  it('goes back to the newest when let go, whatever was ticked', async () => {
    await ticked('a', '2026-01-01');
    await ticked('b', '2026-02-01');
    expect(await getBigCard()).toEqual({ id: 'b', next: null });

    await set('b', false);

    expect(await getBigCard()).toEqual({ id: null, next: null });
  });

  it('waits for a draft to be published', async () => {
    await live('a');
    await set('a', true);
    await draft('b');

    await set('b', true);
    expect(await getBigCard()).toEqual({ id: 'a', next: 'b' });

    await act(publish, 'b');
    expect(await getBigCard()).toEqual({ id: 'b', next: null });
  });

  it.each([
    ['unpublished', unpublish],
    ['trashed', trash],
  ])('is let go by a post that is %s', async (_, takeDown) => {
    // Ticked the old way too: none of those may come back either.
    await ticked('old', '2026-01-01');
    await ticked('a', '2026-02-01');

    await act(takeDown, 'a');

    expect(await getBigCard()).toEqual({ id: null, next: null });
  });

  it('stays when another post is taken down', async () => {
    await live('a');
    await live('b');
    await set('a', true);

    await act(trash, 'b');

    expect((await getBigCard()).id).toBe('a');
  });

  it('refuses a policy page and a post in the trash', async () => {
    await live('terms', {}, 'page');
    const { etag } = await live('a');
    await trashPost('a', etag);

    expect((await set('terms', true)).status).toBe(422);
    expect((await set('a', true)).status).toBe(422);
    expect(recordActivity).not.toHaveBeenCalled();
  });

  it('sends a plain form back to the list', async () => {
    await live('a');

    const res = await call(bigCard, form({ id: 'a', on: '1' }), {
      accept: 'text/html',
    });

    expect(res.headers.get('Location')).toBe(`${LIST}?bigcard=1`);
  });
});

describe('post-create', () => {
  it('makes an empty draft by the signed-in account', async () => {
    const res = await json(create);

    expect(res.status).toBe(200);
    const body = await res.json();
    const found = (await getPost(body.id))!;
    expect(body).toEqual({ ok: true, id: found.post.id, etag: found.etag });
    expect(found.post).toMatchObject({
      kind: 'post',
      author: 'Tyler',
      published: null,
      draft: { title: '', section: 'shop-news', cover: null },
    });
    expect(recordActivity).not.toHaveBeenCalled();
  });

  it('signs the shared account as the shop', async () => {
    signIn('Admin');

    const { id } = await (await json(create, {})).json();

    expect((await recordOf(id)).author).toBe('El Camino');
  });

  it('starts from the content it is given', async () => {
    const { id } = await (
      await json(create, { content: content({ title: 'My copy' }) })
    ).json();

    expect((await recordOf(id)).draft).toEqual(content({ title: 'My copy' }));
  });

  it.each([
    ['content that does not validate', JSON.stringify({ content: {} })],
    ['a body that is not JSON', 'title=x'],
    ['a body that is not an object', '[]'],
  ])('422s on %s', async (_, body) => {
    const res = await call(create, body);

    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ ok: false });
    expect(fake.data.size).toBe(0);
  });

  it('503s when the store is down', async () => {
    fake.state.down = true;

    expect((await json(create)).status).toBe(503);
  });
});

describe('post-save', () => {
  const body = (etag: string, over: Partial<PostContent> = {}) => ({
    id: 'p1',
    etag,
    content: content(over),
  });

  it('saves the draft, leaves the live post, and records nothing', async () => {
    const { etag } = await live('p1');

    const res = await json(save, body(etag, { title: 'Typed' }));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ok: true,
      etag: (await getPost('p1'))!.etag,
    });
    expect((await recordOf('p1')).draft.title).toBe('Typed');
    expect((await recordOf('p1')).published!.title).toBe('New Decks In');
    expect(recordActivity).not.toHaveBeenCalled();
    expect(purgePosts).not.toHaveBeenCalled();
  });

  it('409s on a stale etag and writes nothing', async () => {
    const { etag } = await draft('p1');
    await retitle('p1', 'From the laptop');
    const before = snapshot();

    const res = await json(save, body(etag, { title: 'From the phone' }));

    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ ok: false, reason: 'conflict' });
    expect(snapshot()).toEqual(before);
  });

  // The answer to a save was lost on a weak connection, and the editor asks again.
  it('accepts a stale etag when the draft already holds that content', async () => {
    const { etag } = await draft('p1');
    await json(save, body(etag, { title: 'Typed' }));
    const before = snapshot();

    const res = await json(save, body(etag, { title: 'Typed' }));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ok: true,
      etag: (await getPost('p1'))!.etag,
    });
    expect(snapshot()).toEqual(before);
  });

  it('409s for a post that is gone, so the text can be kept as a copy', async () => {
    const res = await json(save, body('"1"'));

    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ ok: false, reason: 'conflict' });
    expect(fake.data.size).toBe(0);
  });

  it('422s on a javascript: link and writes nothing', async () => {
    const { etag } = await draft('p1');
    const before = snapshot();

    const res = await json(
      save,
      body(etag, {
        doc: {
          type: 'doc',
          content: [
            {
              type: 'paragraph',
              content: [
                {
                  type: 'text',
                  text: 'x',
                  marks: [
                    { type: 'link', attrs: { href: 'javascript:alert(1)' } },
                  ],
                },
              ],
            },
          ],
        },
      })
    );

    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ ok: false, message: 'Invalid link' });
    expect(snapshot()).toEqual(before);
  });

  it.each([
    ['not JSON', 'nope'],
    ['without an etag', JSON.stringify({ id: 'p1', content: content() })],
  ])('422s on a body %s', async (_, sent) => {
    expect((await call(save, sent)).status).toBe(422);
  });

  it('503s when the store is down', async () => {
    fake.state.down = true;

    const res = await json(save, body('"1"'));

    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ ok: false });
  });
});

describe('post-publish', () => {
  it('publishes, purges, and records the title', async () => {
    await draft('p1');

    const res = await act(publish, 'p1');

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ok: true,
      etag: (await getPost('p1'))!.etag,
      warnings: [],
      indexed: true,
    });
    expect(await listed()).toEqual(['p1']);
    expect(purgePosts).toHaveBeenCalled();
    expect(recordActivity).toHaveBeenCalledExactlyOnceWith(expect.anything(), {
      action: 'post.publish',
      summary: 'Published "New Decks In"',
    });
  });

  it.each<[string, Partial<PostContent>]>([
    ['Add a title', { title: '' }],
    ['Write something first', { doc: { type: 'doc', content: [] } }],
  ])('422s with "%s"', async (message, over) => {
    await draft('p1', over);
    const before = snapshot();

    const res = await act(publish, 'p1');

    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({
      ok: false,
      message,
      problems: [message],
      warnings: [],
    });
    expect(snapshot()).toEqual(before);
    expect(recordActivity).not.toHaveBeenCalled();
    expect(purgePosts).not.toHaveBeenCalled();
  });

  it('publishes without a cover, and says so', async () => {
    await draft('p1', { cover: null });

    const res = await act(publish, 'p1');

    expect(res.status).toBe(200);
    expect((await res.json()).warnings).toEqual(['No cover photo']);
  });

  it('409s on a stale etag', async () => {
    const { etag } = await draft('p1');
    await retitle('p1', 'Newer');

    const res = await call(publish, form({ id: 'p1', etag }));

    expect(res.status).toBe(409);
    expect((await recordOf('p1')).published).toBeNull();
    expect(recordActivity).not.toHaveBeenCalled();
  });

  it('refuses a post in the trash', async () => {
    await trashPost('p1', (await draft('p1')).etag);

    const res = await act(publish, 'p1');

    expect(res.status).toBe(422);
    expect((await recordOf('p1')).published).toBeNull();
  });

  it('404s for a post that is not there', async () => {
    const res = await call(publish, form({ id: 'nope', etag: '"1"' }));

    expect(res.status).toBe(404);
  });

  it('tries the index again when it could not be written', async () => {
    await draft('p1');
    fake.state.indexFailures = 1;

    const res = await act(publish, 'p1');

    expect((await res.json()).indexed).toBe(true);
    expect(await listed()).toEqual(['p1']);
  });

  it('still succeeds, and says so, when the list stays behind', async () => {
    await draft('p1');
    fake.state.indexFailures = 2;

    const res = await act(publish, 'p1', {}, 'text/html');

    expect(res.headers.get('Location')).toBe(
      `${LIST}/p1?published=1&unlisted=1`
    );
    expect(recordActivity).toHaveBeenCalled();
  });

  it('redirects a plain form', async () => {
    await draft('p1');
    await draft('p2', { title: '' });

    expect(
      (await act(publish, 'p1', {}, 'text/html')).headers.get('Location')
    ).toBe(`${LIST}/p1?published=1`);
    expect(
      (await act(publish, 'p2', {}, 'text/html')).headers.get('Location')
    ).toBe(`${LIST}/p2?error=incomplete`);
  });

  it('503s when the store is down', async () => {
    fake.state.down = true;

    const res = await call(publish, form({ id: 'p1', etag: '"1"' }));

    expect(res.status).toBe(503);
  });
});

describe('post-unpublish', () => {
  it('takes the post off the site', async () => {
    await live('p1');

    const res = await act(unpublish, 'p1');

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ok: true,
      etag: (await getPost('p1'))!.etag,
      indexed: true,
    });
    expect((await recordOf('p1')).published).toBeNull();
    expect(await listed()).toEqual([]);
    expect(purgePosts).toHaveBeenCalled();
    expect(recordActivity).toHaveBeenCalledWith(expect.anything(), {
      action: 'post.unpublish',
      summary: 'Unpublished "New Decks In"',
    });
  });

  it('tries the index again when it could not be written', async () => {
    await live('p1');
    fake.state.indexFailures = 1;

    expect((await (await act(unpublish, 'p1')).json()).indexed).toBe(true);
    expect(await listed()).toEqual([]);
  });
});

describe('post-unpublish of a legal page', () => {
  it('is refused, so the policy stays up', async () => {
    await live('p1', {}, 'page');
    const before = snapshot();

    const res = await act(unpublish, 'p1');

    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ ok: false });
    expect(snapshot()).toEqual(before);
    expect(recordActivity).not.toHaveBeenCalled();
    expect(purgePosts).not.toHaveBeenCalled();
  });

  it('sends a plain form back to the editor', async () => {
    await live('p1', {}, 'page');

    const res = await act(unpublish, 'p1', {}, 'text/html');

    expect(res.headers.get('Location')).toBe(`${LIST}/p1?error=page`);
  });
});

describe('post-duplicate', () => {
  const copyOf = (res: Response) =>
    res.headers.get('Location')!.split('/').pop()!;

  it('starts a draft from a post and leaves that post alone', async () => {
    await live('p1', { featured: true });
    const before = await recordOf('p1');

    const res = await act(duplicate, 'p1', {}, 'text/html');

    const copy = await recordOf(copyOf(res));
    expect(copy.draft).toEqual(
      content({ title: 'New Decks In (copy)', featured: false })
    );
    expect(copy.published).toBeNull();
    expect(copy.author).toBe('Tyler');
    expect(await recordOf('p1')).toEqual(before);
    expect(recordActivity).toHaveBeenCalledWith(expect.anything(), {
      action: 'post.duplicate',
      summary: 'Copied "New Decks In"',
    });
  });

  it('copies the post as it is now, from a list drawn earlier', async () => {
    const { etag } = await draft('p1');
    await retitle('p1', 'Renamed since');

    const res = await call(duplicate, form({ id: 'p1', etag }), {
      accept: 'text/html',
    });

    expect((await recordOf(copyOf(res))).draft.title).toBe(
      'Renamed since (copy)'
    );
  });

  it('keeps a title within its length, and no title as none', async () => {
    await draft('long', { title: 'x'.repeat(300) });
    await draft('blank', { title: '' });

    const long = await act(duplicate, 'long', {}, 'text/html');
    const blank = await act(duplicate, 'blank', {}, 'text/html');

    expect((await recordOf(copyOf(long))).draft.title).toHaveLength(300);
    expect((await recordOf(copyOf(blank))).draft.title).toBe('');
  });

  it('refuses a legal page and a post in the Trash', async () => {
    await live('page', {}, 'page');
    await trashPost('gone', (await live('gone')).etag);
    const before = snapshot();

    for (const id of ['page', 'gone']) {
      expect((await act(duplicate, id)).status).toBe(422);
    }
    expect(snapshot()).toEqual(before);
    expect(recordActivity).not.toHaveBeenCalled();
  });
});

describe('post-trash', () => {
  it('trashes and unpublishes a post', async () => {
    await live('p1');

    const res = await act(trash, 'p1', {}, 'text/html');

    expect(res.headers.get('Location')).toBe(`${LIST}?trashed=1&id=p1`);
    expect((await recordOf('p1')).trashedAt).not.toBeNull();
    expect(await listed()).toEqual([]);
    expect(purgePosts).toHaveBeenCalled();
    expect(recordActivity).toHaveBeenCalledWith(expect.anything(), {
      action: 'post.trash',
      summary: 'Moved "New Decks In" to the trash',
    });
  });

  it('refuses a legal page', async () => {
    await live('p1', {}, 'page');
    const before = snapshot();

    const res = await act(trash, 'p1');

    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ ok: false });
    expect(snapshot()).toEqual(before);
    expect(recordActivity).not.toHaveBeenCalled();
  });
});

describe('post-restore', () => {
  it('returns a draft, not a published post', async () => {
    await live('p1');
    await trashPost('p1', (await getPost('p1'))!.etag);

    const res = await act(restore, 'p1');

    expect(res.status).toBe(200);
    expect(await recordOf('p1')).toMatchObject({
      published: null,
      trashedAt: null,
    });
    expect(await listed()).toEqual([]);
    expect(recordActivity).toHaveBeenCalledWith(expect.anything(), {
      action: 'post.restore',
      summary: 'Restored "New Decks In" from the trash',
    });
  });

  it('leaves a post that is not in the trash', async () => {
    await live('p1');

    const res = await act(restore, 'p1');

    expect(res.status).toBe(404);
    expect((await recordOf('p1')).published).not.toBeNull();
    expect(recordActivity).not.toHaveBeenCalled();
  });
});

describe('post-discard', () => {
  it('sets the draft back to the published content', async () => {
    await live('p1');
    await retitle('p1', 'Half typed');

    const res = await act(discard, 'p1');

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ok: true,
      etag: (await getPost('p1'))!.etag,
    });
    expect((await recordOf('p1')).draft).toEqual(content());
    expect(recordActivity).toHaveBeenCalledWith(expect.anything(), {
      action: 'post.discard',
      summary: 'Discarded the unpublished changes to "New Decks In"',
    });
  });

  it('leaves a post that was never published', async () => {
    await draft('p1', { title: '' });

    const res = await act(discard, 'p1');

    expect(res.status).toBe(404);
    expect((await recordOf('p1')).draft.title).toBe('');
    expect(recordActivity).not.toHaveBeenCalled();
  });
});

describe('post-version-restore', () => {
  async function republished(): Promise<PostRecord> {
    await live('p1', { title: 'One' });
    await retitle('p1', 'Two');
    await publishPost('p1', (await getPost('p1'))!.etag);
    return recordOf('p1');
  }

  it('puts an earlier version into the draft', async () => {
    const { updatedAt } = await republished();

    const res = await act(versionRestore, 'p1', { at: updatedAt });

    expect(res.status).toBe(200);
    expect((await recordOf('p1')).draft.title).toBe('One');
    expect((await recordOf('p1')).published!.title).toBe('Two');
    expect(recordActivity).toHaveBeenCalledWith(expect.anything(), {
      action: 'post.version-restore',
      summary: 'Restored an earlier version of "Two" into the draft',
    });
  });

  it('404s for a version that is not there', async () => {
    await republished();

    const res = await act(versionRestore, 'p1', { at: 'x' });

    expect(res.status).toBe(404);
    expect(recordActivity).not.toHaveBeenCalled();
  });
});

describe('a form action with no fields', () => {
  it('is refused without a crash', async () => {
    for (const route of FORMS) {
      expect((await call(route)).status).toBe(404);
    }
  });
});

describe('media-upload', () => {
  const file = (bytes: (number | string)[], size = 0) => {
    const head = bytes.flatMap((value) =>
      typeof value === 'number'
        ? [value]
        : [...value].map((char) => char.charCodeAt(0))
    );
    const all = new Uint8Array(Math.max(size, head.length));
    all.set(head);
    const form = new FormData();
    form.set('file', new File([all], 'photo.jpg', { type: 'image/jpeg' }));
    return form;
  };
  const JPEG = [0xff, 0xd8, 0xff, 0xe0, 1, 2, 3];

  beforeEach(() => fake.images.clear());

  it('keeps a photo and answers with its id', async () => {
    const response = await call(mediaUpload, file(JPEG));

    expect(response.status).toBe(200);
    const { ok, mediaId } = await response.json();
    expect(ok).toBe(true);
    expect(mediaId).toMatch(/^[a-f0-9]{32}$/);
    expect([...fake.images.keys()]).toEqual([mediaId]);
    expect(recordActivity).not.toHaveBeenCalled();
  });

  it.each([
    ['an SVG, whatever it calls itself', ['<svg xmlns="x"/>']],
    ['text', ['hello']],
    ['nothing', []],
  ])('refuses %s', async (_, bytes) => {
    const response = await call(mediaUpload, file(bytes));

    expect(response.status).toBe(415);
    expect(fake.images.size).toBe(0);
  });

  it('refuses a request with no file', async () => {
    expect((await call(mediaUpload, new FormData())).status).toBe(415);
    expect((await call(mediaUpload, 'nonsense')).status).toBe(415);
  });

  it('refuses one over 4.5 MB', async () => {
    const response = await call(mediaUpload, file(JPEG, 5_000_000));

    expect(response.status).toBe(413);
    expect(fake.images.size).toBe(0);
  });

  it('refuses a body that says it is too big without reading it', async () => {
    const request = new Request('https://example.com/api/admin/media-upload', {
      method: 'POST',
      headers: {
        origin: 'https://example.com',
        accept: 'application/json',
        'content-length': '6000000',
      },
      body: 'x',
    });

    const response = (await mediaUpload({
      request,
      cookies: { get: () => ({ value: token }) },
    } as unknown as Parameters<APIRoute>[0])) as Response;

    expect(response.status).toBe(413);
    expect(request.bodyUsed).toBe(false);
  });

  it('answers 401 when signed out', async () => {
    token = undefined;

    const response = await call(mediaUpload, file(JPEG));

    expect(response.status).toBe(401);
    expect(fake.images.size).toBe(0);
  });

  it('says so when the store is down', async () => {
    fake.state.down = true;
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const response = await call(mediaUpload, file(JPEG));

    expect(response.status).toBe(503);
  });
});

/**
 * The answer to a publish can be lost on the way back to the phone, which then
 * holds the etag from before it. What was published must not be reported as
 * refused, and another device's work must still be.
 */
describe('a publish whose answer was lost', () => {
  const sent = (over: Partial<PostContent> = {}) =>
    JSON.stringify(content(over));
  const publishing = (etag: string, over: Partial<PostContent> = {}) =>
    call(publish, form({ id: 'p1', etag, content: sent(over) }));
  const saving = (etag: string, over: Partial<PostContent> = {}) =>
    json(save, { id: 'p1', etag, content: content(over) });
  const etagNow = async () => (await getPost('p1'))!.etag;

  it('is answered as published when asked again', async () => {
    const { etag } = await draft('p1');
    await publishing(etag);
    const before = snapshot().filter(([key]) => key !== 'index');
    vi.mocked(recordActivity).mockClear();

    const res = await publishing(etag);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ok: true,
      etag: await etagNow(),
      warnings: [],
      indexed: true,
    });
    // Nothing is published twice: no write, and no second line in the log.
    expect(snapshot().filter(([key]) => key !== 'index')).toEqual(before);
    expect(recordActivity).not.toHaveBeenCalled();
    expect(purgePosts).toHaveBeenCalled();
  });

  it('is answered as published when both tries arrive at once', async () => {
    const { etag } = await draft('p1');

    const both = await Promise.all([publishing(etag), publishing(etag)]);

    expect(both.map((res) => res.status)).toEqual([200, 200]);
    expect(recordActivity).toHaveBeenCalledTimes(1);
  });

  it('is refused if it does not say what it meant to publish', async () => {
    const { etag } = await draft('p1');
    await publishing(etag);

    const res = await call(publish, form({ id: 'p1', etag }));

    expect(res.status).toBe(409);
  });

  it('is refused for text the server does not have', async () => {
    const { etag } = await draft('p1');
    await publishing(etag);

    const res = await publishing(etag, { title: 'Never saved' });

    expect(res.status).toBe(409);
    expect((await recordOf('p1')).published!.title).toBe('New Decks In');
  });

  it.each([
    ['only saved', false],
    ['saved and published', true],
  ])('is refused when another device %s since', async (_what, published) => {
    const { etag } = await draft('p1');
    await retitle('p1', 'From the laptop');
    if (published) await act(publish, 'p1');

    const res = await publishing(etag);

    expect(res.status).toBe(409);
    expect((await recordOf('p1')).draft.title).toBe('From the laptop');
  });

  it('takes the text typed after it, over the etag from before', async () => {
    const { etag } = await draft('p1');
    await publishing(etag);

    const res = await saving(etag, { title: 'Typed after' });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ok: true,
      etag: await etagNow(),
      published: true,
    });
    const record = await recordOf('p1');
    expect(record.draft.title).toBe('Typed after');
    expect(record.published!.title).toBe('New Decks In');
  });

  it('refuses that text when another device saved after the publish', async () => {
    const { etag } = await draft('p1');
    await publishing(etag);
    await retitle('p1', 'From the laptop');
    const before = snapshot();

    const res = await saving(etag, { title: 'From the phone' });

    expect(res.status).toBe(409);
    expect(snapshot()).toEqual(before);
  });

  // The publish that is on the record was made over the laptop's save, not
  // over what the phone had.
  it('refuses it when the publish was of another device’s text', async () => {
    const { etag } = await draft('p1');
    await retitle('p1', 'From the laptop');
    await act(publish, 'p1');
    const before = snapshot();

    const res = await saving(etag, { title: 'From the phone' });

    expect(res.status).toBe(409);
    expect(snapshot()).toEqual(before);
  });

  it('refuses it when the post was taken off the site since', async () => {
    const { etag } = await draft('p1');
    await publishing(etag);
    await act(unpublish, 'p1');

    const res = await saving(etag, { title: 'From the phone' });

    expect(res.status).toBe(409);
  });
});

describe('post-sections', () => {
  const PAGE = '/admin/content/sections';
  const change = async (fields: Record<string, string>) =>
    (await call(sections, form(fields), { accept: 'text/html' })).headers.get(
      'Location'
    );
  const names = async () => (await readSections()).list.map(({ name }) => name);
  const logged = () =>
    vi.mocked(recordActivity).mock.calls.map(([, entry]) => entry.summary);

  it('needs a session', async () => {
    token = undefined;
    expect(await change({ action: 'add', name: 'Team' })).toContain('login');
    expect(snapshot()).toEqual([]);
  });

  it('adds, renames and moves, and says so in the log', async () => {
    expect(await change({ action: 'add', name: 'Team' })).toBe(
      `${PAGE}?saved=add`
    );
    await change({ action: 'rename', slug: 'team', name: 'Team Riders' });
    await change({ action: 'up', slug: 'team' });

    expect((await names()).slice(-2)).toEqual(['Team Riders', 'Skate Lessons']);
    expect(logged()).toEqual([
      'Added the post section Team',
      'Renamed the post section Team to Team Riders',
      'Moved the post section Team Riders up',
    ]);
    expect(purgePosts).toHaveBeenCalledTimes(3);
  });

  it('removes one with posts only with a place for them, leaving them as they are', async () => {
    await live('a', { section: 'contest' });
    const before = await recordOf('a');

    expect(await change({ action: 'remove', slug: 'contest' })).toBe(
      `${PAGE}?error=inuse`
    );
    expect(await names()).toContain('Contest');
    expect(recordActivity).not.toHaveBeenCalled();

    await change({ action: 'remove', slug: 'contest', target: 'demo' });
    expect(await names()).not.toContain('Contest');
    expect((await readSections()).moved).toEqual({ contest: 'demo' });
    expect(await recordOf('a')).toEqual(before);
    expect(logged()).toEqual([
      'Removed the post section Contest and moved its posts to Demo',
    ]);
  });

  it('removes an empty one, and starts a new post in the first there is', async () => {
    await change({ action: 'remove', slug: 'shop-news' });
    const { id } = await (await json(create, {})).json();
    expect((await recordOf(id)).draft.section).toBe('classic-vid');
  });

  it('changes nothing when the store is down', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    fake.state.down = true;
    expect(await change({ action: 'add', name: 'Team' })).toBe(
      `${PAGE}?error=store`
    );
    expect(recordActivity).not.toHaveBeenCalled();
  });

  it('answers 400 to an action it does not know', async () => {
    const response = await call(sections, form({ action: 'x' }));
    expect(response.status).toBe(400);
  });
});
