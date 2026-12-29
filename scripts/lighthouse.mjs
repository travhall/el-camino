// Lighthouse on a spread of pages: three phone runs and one desktop each.
//
//   pnpm lighthouse                          staging, every page in PAGES
//   pnpm lighthouse home decks               only those
//   pnpm lighthouse --url <address> home     another site
//
// Netlify's own score is one run of the home page, on a deploy nobody has
// visited yet, so it reads low and jumps about. Judge by this instead. Each
// page is fetched once first, so the runs see a warm page as a visitor would.
// Reports land in lighthouse/<date>-<time>/. Needs Chrome; the first run
// downloads Lighthouse through npx. Exit code 0 means every page was measured,
// whatever it scored. Run nothing else heavy meanwhile: it skews the timings.
import { execFile } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const STAGING = 'https://elcaminoskateshop.netlify.app';
const VERSION = '12.8.2';
const PHONE_RUNS = 3;
const REPORTS = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'lighthouse'
);

// Products and posts come from the sandbox shop: one that has gone is reported
// as not loading, and wants replacing here.
export const PAGES = [
  ['home', '/'],
  ['shop-all', '/shop/all'],
  ['sale', '/shop/sale'],
  ['skateboards', '/category/skateboards'],
  ['decks', '/category/skateboards/decks'],
  ['trucks', '/category/skateboards/trucks'],
  ['apparel', '/category/apparel'],
  ['tees', '/category/apparel/tees-tops'],
  ['hats', '/category/apparel/hats'],
  ['gifts', '/category/gift-cards-more'],
  ['pdp-deck', '/product/baker-825-rowan-kill-deck'],
  ['pdp-truck', '/product/ace-af-1-hollow-44-limited-kevin-spanky-long-truck'],
  ['pdp-tee', '/product/bronze-truck-t-shirt'],
  ['pdp-crew', '/product/bronze-bull-crewneck'],
  ['pdp-gift', '/product/gift-card'],
  ['news', '/news'],
  ['post', '/news/alien-workshops-photosynthesis'],
  ['post-video', '/news/test-videos-and-social-posts-safe-to-delete'],
  ['post-items', '/news/test-list-of-products-safe-to-delete'],
  ['the-shop', '/the-shop'],
  ['cart', '/cart'],
];

/** @param {string[]} argv */
export function parseArgs(argv) {
  const names = [];
  let url = STAGING;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--url') url = argv[++i] ?? url;
    else if (argv[i] !== '--') names.push(argv[i]);
  }
  return { url: url.replace(/\/+$/, ''), names };
}

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};

/**
 * Performance and timings are the median run; the other scores the worst.
 * @param {any[]} reports Lighthouse JSON reports of one page
 */
export function summarize(reports) {
  const score = (report, category) =>
    Math.round(report.categories[category].score * 100);
  const worst = (category) =>
    Math.min(...reports.map((report) => score(report, category)));
  const timing = (audit) =>
    median(reports.map((report) => report.audits[audit].numericValue));
  const runs = reports.map((report) => score(report, 'performance'));
  return {
    performance: median(runs),
    runs,
    accessibility: worst('accessibility'),
    bestPractices: worst('best-practices'),
    seo: worst('seo'),
    fcp: timing('first-contentful-paint'),
    lcp: timing('largest-contentful-paint'),
    tbt: timing('total-blocking-time'),
    cls: timing('cumulative-layout-shift'),
  };
}

const COLUMNS = [
  ['page', 12, (row) => row.name],
  ['on', 8, (row) => row.form],
  ['perf', 5, (row) => row.performance],
  ['runs', 12, (row) => row.runs.join(',')],
  ['FCP', 6, (row) => (row.fcp / 1000).toFixed(2)],
  ['LCP', 6, (row) => (row.lcp / 1000).toFixed(2)],
  ['TBT', 5, (row) => Math.round(row.tbt)],
  ['CLS', 6, (row) => row.cls.toFixed(3)],
  ['a11y', 5, (row) => row.accessibility],
  ['bp', 4, (row) => row.bestPractices],
  ['seo', 3, (row) => row.seo],
];
const line = (cell) =>
  COLUMNS.map(([title, width, value]) =>
    String(cell(title, value)).padEnd(width)
  )
    .join(' ')
    .trimEnd();

async function runLighthouse(url, { desktop, out, skip }) {
  const args = [
    '-y',
    `lighthouse@${VERSION}`,
    url,
    '--quiet',
    '--output=json',
    `--output-path=${out}`,
    '--only-categories=performance,accessibility,best-practices,seo',
    '--chrome-flags=--headless=new',
  ];
  if (desktop) args.push('--preset=desktop');
  if (skip.length) args.push(`--skip-audits=${skip.join(',')}`);
  await promisify(execFile)('npx', args, { maxBuffer: 32 * 1024 * 1024 });
  const report = JSON.parse(await readFile(out, 'utf8'));
  if (report.runtimeError) throw new Error(report.runtimeError.message);
  return report;
}

/** The status, after reading the whole page so that it is warm. */
async function fetchPage(url) {
  const response = await fetch(url);
  await response.arrayBuffer();
  return response.status;
}

const stamp = (date) => {
  const two = (n) => String(n).padStart(2, '0');
  // The local date: en-CA writes it as YYYY-MM-DD.
  return `${date.toLocaleDateString('en-CA')}-${two(date.getHours())}${two(date.getMinutes())}`;
};

/**
 * @param {string[]} argv
 * @param {{
 *   lighthouse?: (url: string, options: { desktop: boolean, out: string, skip: string[] }) => Promise<any>,
 *   get?: (url: string) => Promise<number>,
 *   log?: (line: string) => unknown,
 *   root?: string,
 *   now?: Date,
 * }} [options]
 */
export async function run(
  argv,
  {
    lighthouse = runLighthouse,
    get = fetchPage,
    log = console.log,
    root = REPORTS,
    now = new Date(),
  } = {}
) {
  const { url, names } = parseArgs(argv);
  const unknown = names.filter(
    (name) => !PAGES.some(([page]) => page === name)
  );
  if (unknown.length) {
    log(`No page called ${unknown.join(', ')}. Pages:`);
    log(PAGES.map(([page]) => page).join(' '));
    return false;
  }

  const folder = join(root, stamp(now));
  await mkdir(folder, { recursive: true });
  // Staging is kept out of search engines on purpose, which would fail SEO.
  const skip = new URL(url).hostname.endsWith('.netlify.app')
    ? ['is-crawlable']
    : [];
  const table = [line((title) => title)];
  log(table[0]);
  let complete = true;

  for (const [name, path] of PAGES) {
    if (names.length && !names.includes(name)) continue;
    try {
      const status = await get(url + path);
      if (status !== 200) throw new Error(String(status));
      for (const [form, count] of [
        ['phone', PHONE_RUNS],
        ['desktop', 1],
      ]) {
        const reports = [];
        for (let n = 1; n <= count; n++) {
          reports.push(
            await lighthouse(url + path, {
              desktop: form === 'desktop',
              out: join(folder, `${name}-${form}-${n}.json`),
              skip,
            })
          );
        }
        const row = { name, form, ...summarize(reports) };
        table.push(line((_, value) => value(row)));
        log(table.at(-1));
      }
    } catch (error) {
      complete = false;
      const failed = `${name}: ${error.message}`;
      table.push(failed);
      log(failed);
    }
  }

  await writeFile(join(folder, 'summary.txt'), `${url}\n${table.join('\n')}\n`);
  log(`Reports in ${folder}`);
  return complete;
}

// Real paths: through a link, a plain comparison would do nothing and exit 0.
if (
  process.argv[1] &&
  realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  process.exitCode = (await run(process.argv.slice(2))) ? 0 : 1;
}
