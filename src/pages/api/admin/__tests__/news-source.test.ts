import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/admin/auth', () => ({
  isAdminAuthenticated: vi.fn().mockReturnValue(true),
  parseAdminFormData: vi.fn(async (request: Request) => {
    try {
      return await request.formData();
    } catch {
      return null;
    }
  }),
}));
vi.mock('@/lib/content/source', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/content/source')>()),
  setNewsSource: vi.fn(),
}));
vi.mock('@/lib/posts/store', () => ({ readIndex: vi.fn() }));
vi.mock('@/lib/cache/cdnPurge', () => ({ purgePosts: vi.fn() }));
vi.mock('@/lib/admin/activityLog', () => ({ recordActivity: vi.fn() }));

import { POST } from '../news-source';
import { recordActivity } from '@/lib/admin/activityLog';
import { isAdminAuthenticated } from '@/lib/admin/auth';
import { purgePosts } from '@/lib/cache/cdnPurge';
import { setNewsSource } from '@/lib/content/source';
import { readIndex } from '@/lib/posts/store';

type Context = Parameters<typeof POST>[0];

const call = (body?: FormData) =>
  POST({
    request: new Request('https://example.com/api/admin/news-source', {
      method: 'POST',
      body,
    }),
    cookies: {},
    redirect: (url: string) =>
      new Response(null, { status: 302, headers: { Location: url } }),
  } as unknown as Context);

const form = (source: string) => {
  const data = new FormData();
  data.set('source', source);
  return data;
};

const PAGE = '/admin/content/news-setup';

const LEGAL = [
  'privacy-policy',
  'return-policy',
  'shipping-policy',
  'terms-and-conditions',
];
const listed = (kind: 'post' | 'page', slug: string) =>
  ({ kind, slug }) as Awaited<ReturnType<typeof readIndex>>[number];
/** One post and all the legal pages. */
const imported = () => [
  listed('post', 'a-post'),
  ...LEGAL.map((slug) => listed('page', slug)),
];

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(isAdminAuthenticated).mockReturnValue(true);
  vi.mocked(setNewsSource).mockResolvedValue(undefined);
  vi.mocked(readIndex).mockResolvedValue(imported());
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('POST /api/admin/news-source', () => {
  it('does nothing without a session', async () => {
    vi.mocked(isAdminAuthenticated).mockReturnValue(false);
    const res = await call(form('admin'));
    expect(res.headers.get('Location')).toBe(`/admin/login?from=${PAGE}`);
    expect(setNewsSource).not.toHaveBeenCalled();
    expect(recordActivity).not.toHaveBeenCalled();
  });

  it.each([
    ['admin', 'Switched news to the posts stored here'],
    ['wordpress', 'Switched news back to WordPress'],
  ])('switches to %s, purges and records it', async (source, summary) => {
    const res = await call(form(source));
    expect(res.headers.get('Location')).toBe(`${PAGE}?saved=switch`);
    expect(setNewsSource).toHaveBeenCalledWith(source);
    expect(purgePosts).toHaveBeenCalled();
    expect(recordActivity).toHaveBeenCalledWith(expect.anything(), {
      action: 'news.source',
      page: 'news',
      summary,
    });
  });

  it.each(['', 'ghost', 'Admin'])('refuses the source "%s"', async (source) => {
    expect((await call(form(source))).status).toBe(400);
    expect(setNewsSource).not.toHaveBeenCalled();
    expect(purgePosts).not.toHaveBeenCalled();
  });

  it('refuses a body that is not a form', async () => {
    expect((await call()).status).toBe(400);
  });

  /** The switch was refused: nothing was saved, purged or recorded. */
  async function refused(location: string) {
    const res = await call(form('admin'));
    expect(res.headers.get('Location')).toBe(`${PAGE}?${location}`);
    expect(setNewsSource).not.toHaveBeenCalled();
    expect(purgePosts).not.toHaveBeenCalled();
    expect(recordActivity).not.toHaveBeenCalled();
  }

  it('refuses to switch to an empty store', async () => {
    vi.mocked(readIndex).mockResolvedValue([]);
    await refused(`error=incomplete&missing=posts,${LEGAL.join()}`);
  });

  it('refuses to switch while a legal page is missing', async () => {
    vi.mocked(readIndex).mockResolvedValue(
      imported().filter((entry) => entry.slug !== 'return-policy')
    );
    await refused('error=incomplete&missing=return-policy');
  });

  it('does not count a post with the address of a legal page', async () => {
    vi.mocked(readIndex).mockResolvedValue([
      ...imported().filter((entry) => entry.slug !== 'return-policy'),
      listed('post', 'return-policy'),
    ]);
    await refused('error=incomplete&missing=return-policy');
  });

  it('refuses to switch when the store cannot be read', async () => {
    vi.mocked(readIndex).mockRejectedValue(new Error('down'));
    await refused('error=unreadable');
  });

  it('switches back to WordPress without reading the store', async () => {
    vi.mocked(readIndex).mockResolvedValue([]);
    const res = await call(form('wordpress'));
    expect(res.headers.get('Location')).toBe(`${PAGE}?saved=switch`);
    expect(setNewsSource).toHaveBeenCalledWith('wordpress');
    expect(readIndex).not.toHaveBeenCalled();
  });

  it('says so, and records nothing, when the switch was not saved', async () => {
    vi.mocked(setNewsSource).mockRejectedValue(new Error('down'));
    const res = await call(form('admin'));
    expect(res.headers.get('Location')).toBe(`${PAGE}?error=switch`);
    expect(purgePosts).not.toHaveBeenCalled();
    expect(recordActivity).not.toHaveBeenCalled();
  });
});
