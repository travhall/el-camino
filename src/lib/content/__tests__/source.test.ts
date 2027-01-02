import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { PostContent, PostDoc, PostRecord } from '@/lib/posts/types';
import type { IndexEntry } from '@/lib/posts/store';

// The two Blobs stores this module reads, as one map of `<store>/<key>`.
const fake = vi.hoisted(() => {
  const data = new Map<string, unknown>();
  /** Store names whose calls reject, or never answer. */
  const state = { down: '', hanging: '' };

  const getStore = vi.fn(({ name }: { name: string }) => {
    const call = async <T>(run: () => T): Promise<T> => {
      if (state.hanging === name) await new Promise(() => {});
      if (state.down === name) throw new Error('Blobs is down');
      return run();
    };
    const read = (key: string) => data.get(`${name}/${key}`) ?? null;
    return {
      get: (key: string) => call(() => read(key)),
      getWithMetadata: (key: string) =>
        call(() => read(key) && { data: read(key), etag: '"1"' }),
      setJSON: (key: string, value: unknown) =>
        call(() => {
          data.set(`${name}/${key}`, value);
          return { modified: true, etag: '"1"' };
        }),
    };
  });

  return { data, state, getStore };
});

vi.mock('@netlify/blobs', () => ({ getStore: fake.getStore }));

import { ContentUnavailable } from '@/lib/posts/store';
import { stripUnsafeHtml } from '../html';
import { plainText } from '../types';
import * as source from '../source';

const doc = (text: string): PostDoc => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
});

const entry = (id: string, over: Partial<IndexEntry> = {}): IndexEntry => ({
  id,
  kind: 'post',
  slug: id,
  title: `Title ${id}`,
  publishedAt: '2026-05-01T12:00:00.000Z',
  updatedAt: '2026-05-02T12:00:00.000Z',
  author: 'Ty',
  section: 'shop-news',
  event: false,
  featured: false,
  tags: [],
  summary: `Summary ${id}`,
  cover: null,
  text: `Text ${id}`,
  thumbUrl: null,
  ...over,
});

const record = (from: IndexEntry, over: Partial<PostRecord> = {}) => {
  const content: PostContent = {
    title: from.title,
    doc: doc(from.text),
    section: from.section,
    event: from.event,
    featured: from.featured,
    tags: from.tags,
    summary: from.summary,
    cover: from.cover,
  };
  return {
    id: from.id,
    kind: from.kind,
    slug: from.slug,
    draft: content,
    published: content,
    author: from.author,
    publishedAt: from.publishedAt,
    updatedAt: from.updatedAt,
    trashedAt: null,
    ...over,
  } satisfies PostRecord;
};

/** The index (newest first, as the store writes it) and its records. */
function seed(...entries: IndexEntry[]) {
  fake.data.set('posts/index', entries);
  for (const one of entries) {
    fake.data.set(`posts/post/${one.id}`, record(one));
  }
}

beforeEach(() => {
  fake.data.clear();
  Object.assign(fake.state, { down: '', hanging: '' });
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('the posts and pages of the store', () => {
  const tags = [{ name: 'Decks', slug: 'decks' }];

  it('getPosts returns the posts, not the pages, newest first', async () => {
    seed(
      entry('new'),
      entry('about', { kind: 'page' }),
      entry('old', { publishedAt: '2025-01-01T00:00:00.000Z' })
    );

    const posts = await source.getPosts();

    expect(posts.map((post) => post.slug)).toEqual(['new', 'old']);
  });

  it('getPost returns the post with its document', async () => {
    seed(entry('one', { slug: 'first-post' }));

    const post = await source.getPost('first-post');

    expect(post).toMatchObject({
      slug: 'first-post',
      title: { rendered: 'Title one' },
      content: { rendered: 'Text one' },
      doc: doc('Text one'),
    });
  });

  it('getPost is null for no slug, an unknown one or a page', async () => {
    seed(entry('about', { kind: 'page' }));

    expect(await source.getPost('')).toBeNull();
    expect(await source.getPost('nope')).toBeNull();
    expect(await source.getPost('about')).toBeNull();
  });

  it.each([
    ['trashed', { trashedAt: '2026-06-01T00:00:00.000Z' }],
    ['unpublished', { published: null }],
  ])('leaves out a %s record the index still lists', async (_what, change) => {
    const post = entry('gone');
    const page = entry('privacy', { kind: 'page', slug: 'privacy-policy' });
    seed(post, page);
    fake.data.set('posts/post/gone', record(post, change));
    fake.data.set('posts/post/privacy', record(page, change));

    expect(await source.getPost('gone')).toBeNull();
    expect(await source.getPages()).toEqual([]);
    expect(await source.getLegalPages()).toEqual([]);
  });

  const pick = (id: string | null, next: string | null = null) =>
    fake.data.set('site-content-settings/big-card', { id, next });

  it('features the picked post and ignores what posts were ticked', async () => {
    seed(entry('ticked', { featured: true }), entry('old'));
    pick('old');

    const news = await source.getNewsPagePosts();

    expect(news.featuredPost?.slug).toBe('old');
    expect(news.regularPosts.map((post) => post.slug)).toEqual(['ticked']);
  });

  it('features a draft picked to take over once it is published', async () => {
    seed(entry('old'));
    pick('old', 'draft');
    expect((await source.getNewsPagePosts()).featuredPost?.slug).toBe('old');

    seed(entry('draft'), entry('old'));
    expect((await source.getNewsPagePosts()).featuredPost?.slug).toBe('draft');
  });

  it.each([null, 'gone'])(
    'features no post when the pick is %s',
    async (id) => {
      seed(entry('ticked', { featured: true }));
      pick(id);

      expect((await source.getNewsPagePosts()).featuredPost).toBeNull();
    }
  );

  it('still has the posts when the pick cannot be read', async () => {
    seed(entry('a', { featured: true }));
    fake.state.down = 'site-content-settings';

    const news = await source.getNewsPagePosts();

    expect(news.featuredPost).toBeNull();
    expect(news.allPosts).toHaveLength(1);
  });

  it('until one is picked, features only the newest ticked post', async () => {
    seed(
      entry('plain'),
      entry('newer', { featured: true }),
      entry('older', { featured: true })
    );

    const news = await source.getNewsPagePosts();

    expect(news.featuredPost?.slug).toBe('newer');
    expect(news.regularPosts.map((post) => post.slug)).toEqual([
      'plain',
      'older',
    ]);
    expect(news.allPosts.map((post) => post.slug)).toEqual([
      'plain',
      'newer',
      'older',
    ]);
  });

  it('has no featured post when none is marked', async () => {
    seed(entry('plain'));

    const news = await source.getNewsPagePosts();

    expect(news.featuredPost).toBeNull();
    expect(news.regularPosts).toHaveLength(1);
  });

  it('getPostsByTag matches tags, and events by the event tag', async () => {
    seed(entry('tagged', { tags }), entry('jam', { event: true }));

    const slugs = async (tag: string) =>
      (await source.getPostsByTag(tag)).map((post) => post.slug);

    expect(await slugs('decks')).toEqual(['tagged']);
    expect(await slugs('event')).toEqual(['jam']);
    expect(await slugs('none')).toEqual([]);
  });

  it('getAllTags counts tags, most used first', async () => {
    seed(
      entry('a', { event: true }),
      entry('b', { tags }),
      entry('c', { tags }),
      entry('page', { kind: 'page', tags })
    );

    expect(await source.getAllTags()).toEqual([
      { name: 'Decks', slug: 'decks', count: 2 },
      { name: 'Event', slug: 'event', count: 1 },
    ]);
  });

  it('getAllCategories counts sections, without Featured', async () => {
    seed(
      entry('a', { section: 'classic-vid', featured: true }),
      entry('b'),
      entry('c')
    );

    expect(await source.getAllCategories()).toEqual([
      { name: 'Shop News', slug: 'shop-news', count: 2 },
      { name: 'Classic Vid', slug: 'classic-vid', count: 1 },
    ]);
  });

  it('files posts under the sections as the shop has them now', async () => {
    seed(entry('a', { section: 'contest' }), entry('b', { section: 'demo' }));
    fake.data.set('site-content-settings/post-sections', {
      list: [
        { slug: 'shop-news', name: 'Shop News' },
        { slug: 'contest', name: 'Contests' },
      ],
      moved: { demo: 'contest' },
    });

    expect(await source.getAllCategories()).toEqual([
      { name: 'Contests', slug: 'contest', count: 2 },
    ]);
  });

  it('getPages returns the pages with their documents', async () => {
    seed(entry('news'), entry('about', { kind: 'page' }));

    const pages = await source.getPages();

    expect(pages).toEqual([
      expect.objectContaining({
        slug: 'about',
        title: { rendered: 'Title about' },
        content: { rendered: '<p>Text about</p>' },
        doc: doc('Text about'),
      }),
    ]);
  });

  it('getLegalPages returns only the legal pages, with documents', async () => {
    seed(
      entry('about', { kind: 'page' }),
      entry('p1', { kind: 'page', slug: 'privacy-policy' }),
      entry('p2', { kind: 'page', slug: 'return-policy' }),
      entry('p3', { kind: 'page', slug: 'shipping-policy' }),
      entry('p4', { kind: 'page', slug: 'terms-and-conditions' })
    );

    const pages = await source.getLegalPages();

    expect(pages.map((page) => page.slug)).toEqual([
      'privacy-policy',
      'return-policy',
      'shipping-policy',
      'terms-and-conditions',
    ]);
    expect(pages[0].doc).toEqual(doc('Text p1'));
  });

  it('rejects rather than showing no news when the store fails', async () => {
    fake.state.down = 'posts';

    for (const read of [
      () => source.getNewsPagePosts(),
      () => source.getPost('one'),
      () => source.getPosts(),
      () => source.getPostsByTag('decks'),
      () => source.getAllTags(),
      () => source.getAllCategories(),
      () => source.getPages(),
    ]) {
      await expect(read()).rejects.toBeInstanceOf(ContentUnavailable);
    }
  });

  const publicReads = [
    ['getPosts', () => source.getPosts()],
    ['getPost', () => source.getPost('one')],
    ['getNewsPagePosts', () => source.getNewsPagePosts()],
    ['getPostsByTag', () => source.getPostsByTag('decks')],
    ['getAllTags', () => source.getAllTags()],
    ['getAllCategories', () => source.getAllCategories()],
    ['getPages', () => source.getPages()],
  ] as const;

  it.each(publicReads)(
    '%s gives up after 8 seconds as unavailable',
    async (_name, read) => {
      vi.useFakeTimers();
      fake.state.hanging = 'posts';
      const settled = vi.fn();
      void read().catch(settled);

      await vi.advanceTimersByTimeAsync(7999);
      expect(settled).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(1);
      expect(settled).toHaveBeenCalledWith(expect.any(ContentUnavailable));
      expect(vi.getTimerCount()).toBe(0);
    }
  );

  it('has no legal links when the store fails', async () => {
    fake.state.down = 'posts';

    expect(await source.getLegalPages()).toEqual([]);
  });

  it('gives up on the legal links after 2 seconds', async () => {
    vi.useFakeTimers();
    fake.state.hanging = 'posts';
    const settled = vi.fn();
    void source.getLegalPages().then(settled);

    await vi.advanceTimersByTimeAsync(1999);
    expect(settled).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toHaveBeenCalledWith([]);
  });
});

describe('toArticle', () => {
  it('has the shape the pages read', () => {
    const post = source.toArticle(
      entry('wp-412', {
        tags: [{ name: 'Decks', slug: 'decks' }],
        event: true,
        cover: { mediaId: 'abc', width: 1600, height: 900 },
        thumbUrl: '/media/abc',
      })
    );

    expect(post).toEqual({
      id: 412,
      date: '2026-05-01T12:00:00.000Z',
      modified: '2026-05-02T12:00:00.000Z',
      slug: 'wp-412',
      title: { rendered: 'Title wp-412' },
      excerpt: { rendered: 'Summary wp-412' },
      content: { rendered: 'Text wp-412' },
      image: {
        url: '/media/abc',
        alt: 'Title wp-412',
        size: { width: 1600, height: 900 },
      },
      section: { name: 'Shop News', slug: 'shop-news' },
      tags: [
        { name: 'Decks', slug: 'decks' },
        { name: 'Event', slug: 'event' },
      ],
      author: 'Ty',
    });
  });

  it.each(['El Camino', 'Featured'])(
    'says no section when its name is %s',
    (name) => {
      const sections = { list: [{ slug: 'shop-news', name }], moved: {} };
      expect(source.toArticle(entry('a'), sections).section).toBeNull();
    }
  );

  it('lists the event tag once', () => {
    const post = source.toArticle(
      entry('a', { event: true, tags: [{ name: 'event', slug: 'event' }] })
    );

    expect(post.tags).toEqual([{ name: 'Event', slug: 'event' }]);
  });

  it('has no picture without a thumbnail, and no size without a cover', () => {
    const image = (over: Partial<IndexEntry>) =>
      source.toArticle(entry('a', over)).image;
    const thumbUrl = 'https://i.ytimg.com/vi/x/hqdefault.jpg';

    expect(image({})).toBeNull();
    expect(image({ thumbUrl })).toEqual({ url: thumbUrl, alt: 'Title a' });
  });

  it('gives every post a stable positive numeric id', () => {
    const id = (of: string) => source.toArticle(entry(of)).id;
    const uuid = '3f2b8c1e-9d4a-4e6f-8b21-0a7c5d9e1f34';

    expect(id('wp-7')).toBe(7);
    expect(id(uuid)).toBe(id(uuid));
    expect(id(uuid)).not.toBe(id('another'));
    for (const of of [uuid, 'another', 'wp-x', 'a']) {
      expect(Number.isSafeInteger(id(of)) && id(of) > 0).toBe(true);
    }
  });
});

describe('typed text', () => {
  // What a browser makes of an HTML string written into an element.
  const parsed = (html: string) => {
    const element = document.createElement('div');
    element.innerHTML = html;
    return element;
  };

  // No `-->` here: happy-dom (not a browser) repeats text that holds a bare one.
  const attacks = [
    '<img src=x onerror=1>',
    '</h2><script>alert(1)</script>',
    '<!-- wp:event <iframe src="https://youtube.com/embed/x"></iframe>',
    'Buy one=get one, &lt;b&gt; &amp; &#60; &copy; stay as typed',
  ];

  it.each(attacks)('never becomes markup: %s', (typed) => {
    const made = entry('a', { title: typed, summary: typed, text: typed });
    seed(made);
    const post = source.toArticle(made);

    for (const html of [
      stripUnsafeHtml(post.title.rendered),
      stripUnsafeHtml(post.excerpt.rendered),
      stripUnsafeHtml(post.content.rendered),
    ]) {
      expect(html).not.toContain('<');
      expect(parsed(html).children).toHaveLength(0);
      expect(parsed(html).textContent).toBe(typed);
    }
  });

  it.each(attacks)('never becomes markup on a page: %s', async (typed) => {
    seed(entry('a', { kind: 'page', title: typed, text: typed }));

    const [page] = await source.getPages();

    // The policy modal writes both into innerHTML as they are.
    const title = parsed(page.title.rendered);
    expect(title.children).toHaveLength(0);
    expect(title.textContent).toBe(typed);
    const content = parsed(page.content.rendered);
    expect(content.innerHTML.startsWith('<p>')).toBe(true);
    expect(content.querySelectorAll('*')).toHaveLength(1);
    expect(content.textContent).toBe(typed);
  });

  // The same words for the places that escape them again.
  it.each(attacks)('reads as typed as plain text: %s', async (typed) => {
    const made = entry('a', { title: typed, summary: typed, text: typed });
    seed(made, entry('privacy', { kind: 'page', title: typed }));

    const post = source.toArticle(made);
    const [page] = await source.getPages();

    for (const field of [post.title, post.excerpt, post.content, page.title]) {
      expect(plainText(field)).toBe(typed);
    }
  });

  it('encodes every ampersand for HTML, and nothing else it need not', () => {
    const typed = 'Tom & Jerry\'s "deck" > R&D, 50% off';
    const html = 'Tom &amp; Jerry\'s "deck" > R&amp;D, 50% off';
    const post = source.toArticle(
      entry('a', { title: typed, summary: typed, text: typed })
    );

    for (const field of [post.title, post.excerpt, post.content]) {
      expect(field.rendered).toBe(html);
      expect(parsed(field.rendered).textContent).toBe(typed);
      // Titles are also shown as plain text (browser tab, footer link,
      // search), where an entity would show as written.
      expect(plainText(field)).toBe(typed);
    }
  });

  it('is not encoded where the pages escape it themselves', () => {
    const name = 'Tom <& Co';
    const post = source.toArticle(
      entry('a', {
        title: name,
        author: name,
        tags: [{ name, slug: 'tom' }],
        thumbUrl: '/media/abc',
      })
    );

    expect(post.author).toBe(name);
    expect(post.tags.at(-1)?.name).toBe(name);
    expect(post.image?.alt).toBe(name);
  });
});
