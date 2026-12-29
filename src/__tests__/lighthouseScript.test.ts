// @vitest-environment node
/**
 * scripts/lighthouse.mjs: Lighthouse on a spread of pages. Netlify's own score
 * is one cold run of the home page, so this is what performance is judged by.
 */
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PAGES, parseArgs, run, summarize } from '../../scripts/lighthouse.mjs';

const STAGING = 'https://elcaminoskateshop.netlify.app';

const report = (performance: number, accessibility = 1) => ({
  categories: {
    performance: { score: performance },
    accessibility: { score: accessibility },
    'best-practices': { score: 1 },
    seo: { score: 1 },
  },
  audits: {
    'first-contentful-paint': { numericValue: 1200 },
    'largest-contentful-paint': { numericValue: performance * 3000 },
    'total-blocking-time': { numericValue: 0 },
    'cumulative-layout-shift': { numericValue: 0.001 },
  },
});

describe('parseArgs', () => {
  it('measures staging, every page, unless told otherwise', () => {
    expect(parseArgs([])).toEqual({ url: STAGING, names: [] });
  });

  it('takes page names and another site', () => {
    expect(
      parseArgs(['home', '--url', 'http://localhost:4321/', 'decks'])
    ).toEqual({ url: 'http://localhost:4321', names: ['home', 'decks'] });
  });
});

describe('summarize', () => {
  it('takes the median run and keeps the worst other scores', () => {
    const summary = summarize([report(0.9), report(0.99, 0.98), report(0.95)]);

    expect(summary.performance).toBe(95);
    expect(summary.runs).toEqual([90, 99, 95]);
    expect(summary.accessibility).toBe(98);
    expect(summary.lcp).toBe(2850);
  });
});

describe('run', () => {
  let root: string;
  let calls: { url: string; desktop: boolean; skip: string[] }[];
  let lines: string[];
  const options = (statuses: Record<string, number> = {}) => ({
    root,
    now: new Date(2026, 0, 2, 3, 4),
    log: (line: string) => lines.push(line),
    get: async (url: string) => statuses[new URL(url).pathname] ?? 200,
    lighthouse: async (
      url: string,
      { desktop, skip }: { desktop: boolean; skip: string[] }
    ) => {
      calls.push({ url, desktop, skip });
      return report(0.97);
    },
  });

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'lighthouse-'));
    calls = [];
    lines = [];
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('covers listings, products, News and the cart', () => {
    const paths = PAGES.map(([, path]) => path);
    for (const start of [
      '/shop/',
      '/category/',
      '/product/',
      '/news/',
      '/cart',
    ]) {
      expect(paths.some((path) => path.startsWith(start))).toBe(true);
    }
  });

  it('gives each page three phone runs and one desktop', async () => {
    expect(await run(['home'], options())).toBe(true);

    expect(calls.map((c) => c.desktop)).toEqual([false, false, false, true]);
    expect(calls[0].url).toBe(`${STAGING}/`);
    // Staging blocks indexing on purpose.
    expect(calls[0].skip).toEqual(['is-crawlable']);
    const [folder] = await readdir(root);
    expect(folder).toBe('2026-01-02-0304');
    expect(await readFile(join(root, folder, 'summary.txt'), 'utf8')).toContain(
      'home'
    );
  });

  it('checks indexing on a site that should be indexed', async () => {
    await run(
      ['home', '--url', 'https://www.elcaminoskateshop.com'],
      options()
    );

    expect(calls[0].skip).toEqual([]);
  });

  it('says which page did not load, and fails', async () => {
    expect(await run(['home', 'cart'], options({ '/cart': 404 }))).toBe(false);

    expect(calls).toHaveLength(4);
    expect(lines.join('\n')).toContain('cart: 404');
  });

  it('names the pages it knows when given one it does not', async () => {
    expect(await run(['nope'], options())).toBe(false);

    expect(calls).toHaveLength(0);
    expect(lines.join('\n')).toContain('pdp-deck');
  });
});
