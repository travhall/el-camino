// @vitest-environment node
/**
 * The public pages on the switchable content source (plan 258), rendered with
 * AstroContainer. The source is mocked; its own tests cover what it returns.
 */
import { existsSync } from 'node:fs';
import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { Window } from 'happy-dom';
import { ContentUnavailable } from '@/lib/posts/store';
import type { PostDoc } from '@/lib/posts/types';
import type { WordPressPage, WordPressPost } from '@/lib/wordpress/types';

const source = vi.hoisted(() => ({
  getPost: vi.fn(),
  getPosts: vi.fn(),
  getNewsPagePosts: vi.fn(),
  getAllCategories: vi.fn(),
  getAllTags: vi.fn(),
  getPostsByTag: vi.fn(),
  getPages: vi.fn(),
  getLegalPages: vi.fn(),
  getNewsSource: vi.fn(),
}));
const shop = vi.hoisted(() => ({
  readCatalog: vi.fn(),
  soldOutIds: vi.fn(async () => new Set<string>()),
}));

vi.mock('@/lib/content/source', () => source);
vi.mock('@/lib/posts/catalog', () => shop);
// No Blobs and no Square: the header and footer fall back to their defaults.
vi.mock('@netlify/blobs', () => ({
  getStore: () => {
    throw new Error('No Blobs in this test');
  },
}));
vi.mock('@/lib/square/categoryNav', () => ({
  getCategoriesForSidebar: async () => [],
  getNavigationCategories: async () => [],
}));
vi.mock('@/lib/square/categoryImages', () => ({
  getCategoryImageUrls: async () => ({}),
}));

import ArticlePage from '@/pages/news/[slug].astro';
import NewsPage from '@/pages/news/index.astro';
import TagPage from '@/pages/news/tag/[slug].astro';
import HomePage from '@/pages/index.astro';
import LegalPage from '@/pages/legal/[slug].astro';
import Footer from '@/components/Footer.astro';
import CartFooter from '@/components/CartFooter.astro';
import { GET as newsSitemap } from '@/pages/sitemap-news.xml';

const ORIGIN = 'https://www.elcaminoskateshop.com';
const UNAVAILABLE = 'News is unavailable right now.';
const PHOTO = 'a'.repeat(32);

const doc: PostDoc = {
  type: 'doc',
  content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'From the doc' }] },
  ],
};

const post = (over: Partial<WordPressPost> = {}): WordPressPost => ({
  id: 1,
  date: '2026-05-01T12:00:00.000Z',
  modified: '2026-05-01T12:00:00.000Z',
  slug: 'a-post',
  title: { rendered: 'A post' },
  excerpt: { rendered: '<p>Girl&#8217;s video [&hellip;]</p>\n' },
  content: { rendered: '<p>From WordPress</p>' },
  ...over,
});

const withImage = (url: string): WordPressPost['_embedded'] => ({
  'wp:featuredmedia': [{ source_url: url, alt_text: 'cover' }],
});

/** Typed `I <3 skating`, as our store sends it. */
const hearts = { rendered: 'I &lt;3 skating', typed: 'I <3 skating' };

const page = (over: Partial<WordPressPage> = {}): WordPressPage => ({
  id: 2,
  date: '2026-05-01T12:00:00.000Z',
  slug: 'return-policy',
  title: { rendered: 'Return Policy' },
  content: { rendered: '<p>From WordPress</p>' },
  ...over,
});

let container: AstroContainer;

beforeAll(async () => {
  container = await AstroContainer.create();
});

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  source.getPost.mockReset().mockResolvedValue(post());
  source.getNewsSource.mockReset().mockResolvedValue('wordpress');
  shop.readCatalog.mockReset().mockResolvedValue([]);
  source.getPosts.mockReset().mockResolvedValue([post()]);
  source.getNewsPagePosts.mockReset().mockResolvedValue({
    featuredPost: null,
    regularPosts: [post()],
    allPosts: [post()],
  });
  source.getAllCategories.mockReset().mockResolvedValue([]);
  source.getAllTags.mockReset().mockResolvedValue([]);
  source.getPostsByTag.mockReset().mockResolvedValue([post()]);
  source.getPages.mockReset().mockResolvedValue([]);
  source.getLegalPages.mockReset().mockResolvedValue([page()]);
});

type Component = Parameters<AstroContainer['renderToResponse']>[0];

async function render(
  component: Component,
  path: string,
  params: Record<string, string> = {}
) {
  const response = await container.renderToResponse(component, {
    request: new Request(`http://localhost${path}`),
    params,
    locals: { nonce: 'n' } as never,
    partial: false,
  });
  const html = await response.text();
  // happy-dom must not try to load the page's scripts and styles.
  const window = new Window({
    settings: {
      disableJavaScriptEvaluation: true,
      disableJavaScriptFileLoading: true,
      disableCSSFileLoading: true,
      handleDisabledFileLoadingAsSuccess: true,
    },
  });
  window.document.write(html);
  return { response, html, document: window.document };
}

type Rendered = Awaited<ReturnType<typeof render>>;

const meta = ({ document }: Rendered, selector: string) =>
  document.querySelector(selector)?.getAttribute('content');
const og = (rendered: Rendered) => meta(rendered, 'meta[property="og:image"]');
const description = (rendered: Rendered) =>
  meta(rendered, 'meta[name="description"]');
const jsonLd = ({ document }: Rendered, type: string) =>
  [...document.querySelectorAll('script[type="application/ld+json"]')]
    .map((script) => JSON.parse(script.textContent ?? ''))
    .find((data) => data['@type'] === type);

describe('the article page', () => {
  const article = () => render(ArticlePage, '/news/a-post', { slug: 'a-post' });

  it('renders a document from our store', async () => {
    source.getPost.mockResolvedValue(post({ doc }));

    const { document } = await article();

    expect(document.querySelector('.post-body p')?.textContent).toBe(
      'From the doc'
    );
    expect(document.querySelector('article')?.textContent).not.toContain(
      'From WordPress'
    );
  });

  it('renders WordPress content as before', async () => {
    const { document } = await article();

    expect(document.querySelector('.post-body')).toBeNull();
    expect(document.querySelector('article')?.textContent).toContain(
      'From WordPress'
    );
  });

  it('shares the cover and the excerpt', async () => {
    const cover = 'https://elcaminoskateshop.wordpress.com/a.jpg';
    source.getPost.mockResolvedValue(post({ _embedded: withImage(cover) }));

    const rendered = await article();

    expect(og(rendered)).toBe(cover);
    expect(description(rendered)).toBe('Girl\u2019s video [\u2026]');
    expect(jsonLd(rendered, 'Article').image).toMatch(
      `${ORIGIN}/.netlify/images?url=`
    );
  });

  it('gives an uploaded cover a full address', async () => {
    source.getPost.mockResolvedValue(
      post({ doc, _embedded: withImage(`/media/${PHOTO}`) })
    );

    const rendered = await article();

    // Resized: the upload itself is larger than sharing sites want.
    expect(og(rendered)).toBe(
      `${ORIGIN}/.netlify/images?url=%2Fmedia%2F${PHOTO}&w=1200&q=80&fm=jpg`
    );
    expect(jsonLd(rendered, 'Article').image).toMatch(
      `${ORIGIN}/.netlify/images?url=%2Fmedia%2F${PHOTO}`
    );
  });

  it('keeps the site image for a post without one', async () => {
    const rendered = await article();

    expect(og(rendered)).toBeTruthy();
    expect(og(rendered)).not.toContain('a.jpg');
    expect(jsonLd(rendered, 'Article').image).toBeUndefined();
  });

  it('shows a typed title as typed, and never as markup', async () => {
    source.getPost.mockResolvedValue(
      post({ doc, title: hearts, excerpt: hearts })
    );

    const rendered = await article();

    expect(rendered.document.title).toBe('I <3 skating | El Camino');
    expect(rendered.document.querySelector('h1')?.textContent?.trim()).toBe(
      'I <3 skating'
    );
    expect(description(rendered)).toBe('I <3 skating');
    expect(jsonLd(rendered, 'Article').headline).toBe('I <3 skating');
    expect(jsonLd(rendered, 'Article').description).toBe('I <3 skating');
    expect(rendered.html).not.toContain('<3 skating</');
  });

  it('says it is an article, when it was written and where it lives', async () => {
    const rendered = await article();

    expect(meta(rendered, 'meta[property="og:type"]')).toBe('article');
    expect(meta(rendered, 'meta[property="article:published_time"]')).toBe(
      '2026-05-01T12:00:00.000Z'
    );
    expect(meta(rendered, 'meta[property="article:modified_time"]')).toBe(
      '2026-05-01T12:00:00.000Z'
    );
    const data = jsonLd(rendered, 'Article');
    expect(data.mainEntityOfPage).toBe(`${ORIGIN}/news/a-post`);
    // Search engines fetch the logo, so it has to be a file we serve.
    expect(
      existsSync(`public${new URL(data.publisher.logo.url).pathname}`)
    ).toBe(true);
    const shopData = jsonLd(rendered, 'LocalBusiness');
    expect(existsSync(`public${new URL(shopData.logo).pathname}`)).toBe(true);
  });

  const HINTS = 'link[href*="wp.com"], link[href*="gravatar"]';
  const items = [{ id: 'ITEM1', name: 'Deck' }];
  const withDeck: PostDoc = {
    type: 'doc',
    content: [{ type: 'products', attrs: { items, style: 'list' } }],
  };
  const deck = {
    id: 'ITEM1',
    title: 'Deck',
    price: 60,
    image: '',
    url: '/product/deck',
    variationId: 'VAR1',
    variations: [{ variationId: 'VAR1', price: 60 }],
  };

  it('keeps a post of ours at the CDN, purged by publishing', async () => {
    source.getPost.mockResolvedValue(post({ doc }));

    const { response, document } = await article();

    const cdn = response.headers.get('Netlify-CDN-Cache-Control');
    expect(cdn).toContain('s-maxage=300');
    expect(cdn).toContain('durable');
    expect(response.headers.get('Netlify-Cache-Tag')).toBe('posts');
    expect(document.querySelectorAll(HINTS)).toHaveLength(0);
  });

  it('and by the shop when a Product in it changes', async () => {
    source.getPost.mockResolvedValue(post({ doc: withDeck }));
    shop.readCatalog.mockResolvedValue([deck]);

    const { response } = await article();

    expect(response.headers.get('Netlify-Cache-Tag')?.split(',')).toEqual([
      'posts',
      'product-ITEM1',
      'products',
      'variation-VAR1',
    ]);
  });

  it('but not one drawn without its Products', async () => {
    source.getPost.mockResolvedValue(post({ doc: withDeck }));

    const { response } = await article();

    expect(response.headers.get('Netlify-CDN-Cache-Control')).toBe('no-store');
    expect(response.headers.get('Netlify-Cache-Tag')).toBeNull();
  });

  it('leaves a WordPress post as it was', async () => {
    const { response, document } = await article();

    expect(response.headers.get('Netlify-CDN-Cache-Control')).toBeNull();
    expect(document.querySelectorAll(HINTS).length).toBeGreaterThan(0);
  });

  it('is 404 for a post that is not there', async () => {
    source.getPost.mockResolvedValue(null);

    expect((await article()).response.status).toBe(404);
  });

  it('is 503, uncached, when the posts cannot be read', async () => {
    source.getPost.mockRejectedValue(new ContentUnavailable('down'));

    const { response } = await article();

    expect(response.status).toBe(503);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
  });
});

describe.each([
  ['the home page', () => render(HomePage, '/'), 'getNewsPagePosts'],
  ['the news page', () => render(NewsPage, '/news'), 'getNewsPagePosts'],
  [
    'a tag page',
    () => render(TagPage, '/news/tag/decks', { slug: 'decks' }),
    'getPostsByTag',
  ],
] as const)('%s', (name, open, read) => {
  it('tags its response so a publish can purge it', async () => {
    const { response, document } = await open();

    expect(response.headers.get('Netlify-Cache-Tag')).toBe('posts');
    expect(document.body.textContent).not.toContain(UNAVAILABLE);
    expect(document.querySelector('a[href="/news/a-post"]')).not.toBeNull();
    const cdn = response.headers.get('Netlify-CDN-Cache-Control');
    if (name === 'a tag page') expect(cdn).toBeNull();
    else expect(cdn).toContain('durable');
  });

  it('says so, uncached, when the posts cannot be read', async () => {
    source[read].mockRejectedValue(new ContentUnavailable('down'));

    const { response, document } = await open();

    expect(response.status).toBe(200);
    expect(document.body.textContent).toContain(UNAVAILABLE);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(response.headers.get('Netlify-CDN-Cache-Control')).toBe('no-store');
    expect(response.headers.get('Netlify-Cache-Tag')).toBeNull();
  });
});

describe('the news page', () => {
  it('connects ahead to WordPress only while posts come from there', async () => {
    const hints = async () =>
      (await render(NewsPage, '/news')).document.querySelectorAll(
        'link[href*="wordpress.com"]'
      ).length;

    expect(await hints()).toBeGreaterThan(0);
    source.getNewsSource.mockResolvedValue('admin');
    expect(await hints()).toBe(0);
  });

  it('searches and sorts by the typed words', async () => {
    const posts = [
      post({ slug: 'hearts', title: hearts }),
      post({ slug: 'other' }),
    ];
    source.getNewsPagePosts.mockResolvedValue({
      featuredPost: null,
      regularPosts: posts,
      allPosts: posts,
    });

    const { document } = await render(NewsPage, '/news?search=%3C3');

    expect(document.querySelector('a[href="/news/hearts"]')).not.toBeNull();
    expect(document.querySelector('a[href="/news/other"]')).toBeNull();
  });
});

describe('the legal page', () => {
  const open = () =>
    render(LegalPage, '/legal/return-policy', { slug: 'return-policy' });

  it('renders a document outside the WordPress styles', async () => {
    source.getLegalPages.mockResolvedValue([page({ doc, title: hearts })]);

    const { document } = await open();

    const body = document.querySelector('.post-body');
    expect(body?.textContent).toContain('From the doc');
    expect(body?.closest('.wp-content-block')).toBeNull();
    const h1 = document.querySelector('article h1');
    expect(h1?.textContent?.trim()).toBe('I <3 skating');
    expect(h1?.closest('.wp-content-block')).not.toBeNull();
    expect(document.title).toBe('I <3 skating | El Camino');
  });

  it('renders WordPress content as before', async () => {
    const { document } = await open();

    const article = document.querySelector('article')!;
    expect(article.classList.contains('wp-content-block')).toBe(true);
    expect(article.textContent).toContain('From WordPress');
    expect(document.querySelector('.post-body')).toBeNull();
  });

  it('keeps its own text when the page cannot be read', async () => {
    source.getLegalPages.mockResolvedValue([]);
    source.getPages.mockRejectedValue(new ContentUnavailable('down'));

    const { response, document } = await open();

    expect(response.status).toBe(200);
    expect(document.body.textContent).toContain('within 30 days');
  });
});

describe.each([
  ['the footer', Footer],
  ['the cart footer', CartFooter],
])('%s', (_name, component) => {
  it('labels a button as typed and keeps HTML for the window', async () => {
    source.getLegalPages.mockResolvedValue([page({ title: hearts })]);

    const { document } = await render(component, '/cart');

    expect(
      document.querySelector('[data-policy-slug]')?.textContent?.trim()
    ).toBe('I <3 skating');
    const [data] = JSON.parse(
      document.getElementById('legal-pages-data')!.textContent!
    );
    expect(data.title.rendered).toBe(hearts.rendered);
  });
});

describe('the news sitemap', () => {
  const read = async () => {
    const response = await newsSitemap({} as never);
    return { response, xml: await response.text() };
  };

  it('lists each post and tag once', async () => {
    const tagged = (slug: string) =>
      post({
        slug,
        _embedded: {
          'wp:term': [
            [
              { name: 'Decks', slug: 'decks', taxonomy: 'post_tag' },
              { name: 'News', slug: 'news', taxonomy: 'category' },
            ],
          ],
        },
      });
    source.getPosts.mockResolvedValue([tagged('one'), tagged('two&three')]);

    const { response, xml } = await read();

    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toContain('xml');
    expect(xml).toContain(
      `<loc>${ORIGIN}/news/one</loc><lastmod>2026-05-01T12:00:00.000Z</lastmod>`
    );
    expect([...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1])).toEqual([
      `${ORIGIN}/news/one`,
      `${ORIGIN}/news/two&amp;three`,
      `${ORIGIN}/news/tag/decks`,
    ]);
    expect(response.headers.get('Netlify-Cache-Tag')).toBe('posts');
    expect(response.headers.get('Netlify-CDN-Cache-Control')).toContain(
      'durable'
    );
  });

  it('is 503, uncached, when the posts cannot be read', async () => {
    source.getPosts.mockRejectedValue(new ContentUnavailable('down'));

    const { response } = await read();

    expect(response.status).toBe(503);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
  });

  it('does not cache an empty list, which may be a failed read', async () => {
    source.getPosts.mockResolvedValue([]);

    const { response } = await read();

    expect(response.headers.get('Netlify-CDN-Cache-Control')).toBe('no-store');
  });
});
