// @vitest-environment node
/**
 * Regression tests for ArticleGrid's empty/error/loaded states (plan 191).
 * The grid is server-rendered, so an empty `posts` array must never render
 * skeletons — that made the homepage show permanent skeletons whenever
 * there were no posts.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect, vi } from 'vitest';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import ArticleGrid from '../ArticleGrid.astro';
import type { Article } from '@/lib/content/types';

// The first render compiles ArticleGrid and its card components through Vite,
// which took 3.7 s alone and timed out (5 s default) under full-suite load,
// failing the pre-commit hook on clean code. A slow cold start is not a bug.
vi.setConfig({ testTimeout: 20_000 });

const post: Article = {
  id: 1,
  date: '2026-01-01T00:00:00',
  modified: '2026-01-01T00:00:00',
  slug: 'test-post',
  title: { rendered: 'Test Post Title' },
  excerpt: { rendered: '<p>Excerpt</p>' },
  content: { rendered: 'Content' },
  image: null,
  section: null,
  tags: [],
  author: 'Ty',
};

async function render(props: Record<string, unknown>): Promise<string> {
  const container = await AstroContainer.create();
  return container.renderToString(ArticleGrid, {
    props,
    locals: { nonce: 'test' },
    request: new Request('http://localhost/'),
  });
}

describe('ArticleGrid', () => {
  it('renders the empty state, not skeletons, when posts is empty', async () => {
    const html = await render({ posts: [], showSidebar: true });
    expect(html).toContain('Nothing new on the wall yet');
    expect(html).toContain('href="/shop/all"');
    expect(html).not.toContain('loading-article-card');
    expect(html).not.toContain('Loading article...');
  });

  it('makes the empty state span the full grid width', async () => {
    const html = await render({ posts: [], showSidebar: true });
    expect(html).toMatch(
      /<div class="[^"]*text-center[^"]*col-span-full[^"]*"/
    );
  });

  it('renders only the error banner when posts is empty and error is set', async () => {
    const html = await render({
      posts: [],
      error: 'We could not load the news.',
      showSidebar: true,
    });
    expect(html).toContain('We could not load the news.');
    expect(html).not.toContain('Nothing new on the wall yet');
    expect(html).not.toContain('loading-article-card');
  });

  it('renders cards and no empty state when posts exist', async () => {
    const html = await render({ posts: [post], showSidebar: true });
    expect(html).toContain('Test Post Title');
    expect(html).not.toContain('Nothing new on the wall yet');
    expect(html).not.toContain('loading-article-card');
  });

  // Plan 230. Chrome ignores an `opacity: 0` element as an LCP candidate, so
  // cards that start hidden make LCP wait for the script that reveals them
  // (2.0 s of /news's 4.1 s on throttled mobile). Cards in the first viewport
  // must be visible in the server HTML; the rest keep the scroll-in reveal.
  describe('filterable news grid: first cards are not hidden behind JS (plan 230)', () => {
    const posts: Article[] = Array.from({ length: 8 }, (_, i) => ({
      ...post,
      id: i + 1,
      slug: `post-${i + 1}`,
      title: { rendered: `Post ${i + 1}` },
    }));

    const wrapperClasses = (html: string): string[] =>
      [
        ...html.matchAll(
          /<div class="([^"]*\barticle-card-wrapper\b[^"]*)"[^>]*\brole="article"/g
        ),
      ].map((m) => m[1]);

    it('grid view: the first four cards are shown, the rest are not', async () => {
      const html = await render({ posts, filterable: true, view: 'grid' });
      const classes = wrapperClasses(html);

      expect(classes).toHaveLength(8);
      classes.forEach((c, i) => {
        const tokens = c.split(/\s+/);
        expect(tokens.includes('opacity-100'), `card ${i}`).toBe(i < 4);
        expect(tokens.includes('opacity-0'), `card ${i}`).toBe(i >= 4);
      });
    });

    it('list view: the first two cards are shown, the rest are not', async () => {
      const html = await render({ posts, filterable: true, view: 'list' });
      const classes = wrapperClasses(html);

      expect(classes).toHaveLength(8);
      classes.forEach((c, i) => {
        const tokens = c.split(/\s+/);
        expect(tokens.includes('opacity-100'), `card ${i}`).toBe(i < 2);
        expect(tokens.includes('opacity-0'), `card ${i}`).toBe(i >= 2);
      });
    });

    it('still marks every card for the filter and reveal scripts', async () => {
      const html = await render({ posts, filterable: true, view: 'grid' });

      expect(html.match(/data-initial-index="\d+"/g)).toHaveLength(8);
      expect(html.match(/data-variant="grid"/g)).toHaveLength(8);
    });

    it('the news page ships a noscript rule that shows the hidden cards', () => {
      // Without JS nothing reveals the cards that start `opacity-0`.
      const page = readFileSync(
        resolve(__dirname, '../../pages/news/index.astro'),
        'utf8'
      );
      const noscript = /<noscript>([\s\S]*?)<\/noscript>/.exec(page)?.[1] ?? '';

      expect(noscript).toContain('.article-card-wrapper.opacity-0');
      expect(noscript).toMatch(/opacity:\s*1/);
      expect(noscript).toMatch(/transform:\s*none/);
    });

    // Cards in the server HTML run the shared entrance
    // (styles/animations/card-entrance.css) with no script to wait for.
    it('gives each first card its place, and needs no script to show it', async () => {
      const html = await render({ posts, filterable: true, view: 'grid' });

      expect(html).toMatch(/opacity-100[^>]*style="--i: ?0/);
      expect(html).toMatch(/opacity-100[^>]*style="--i: ?3/);
      // The inline script that armed them carried the page's nonce.
      expect(html).not.toContain('<script nonce="test">');
    });

    it.each([
      [
        'grid',
        '[--cols:1] xs:[--cols:2] sm:[--cols:3] xl:[--cols:4] 2xl:[--cols:5]',
      ],
      ['list', '[--cols:1] min-[1440px]:[--cols:2]'],
    ])(
      'tells the entrance how many %s cards sit in a row',
      async (view, expected) => {
        const html = await render({ posts, filterable: true, view });
        const classes =
          /class="([^"]*)" id="filterable-article-grid"/.exec(html)?.[1] ?? '';

        for (const token of expected.split(' ')) {
          expect(classes.split(/\s+/)).toContain(token);
        }
      }
    );

    it('keeps the home page masonry columns', async () => {
      const html = await render({ posts });
      const classes =
        /class="(article-grid [^"]*)"/.exec(html)?.[1].split(/\s+/) ?? [];

      expect(classes).toEqual(
        expect.arrayContaining([
          'grid-cols-1',
          'justify-center',
          'md:grid-cols-6',
          '3xl:grid-cols-8',
        ])
      );
    });

    it('on the home page, brings cards in one after another', async () => {
      const html = await render({ posts });

      expect(html).toMatch(/article-grid [^"]*\[--cols:1\]/);
      expect(html).toContain('--i: 0');
      expect(html).toContain('--i: 7');
    });
  });
});
