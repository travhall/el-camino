// @vitest-environment node
/**
 * Guard for plan 256: every handler under `src/pages/api/admin/` checks the
 * admin session.
 *
 * The middleware only protects `/admin/*` pages, not `/api/admin/*`, so each
 * route's own `isAdminAuthenticated` call is the only thing between the
 * internet and "mark shipped", "send customers email" and "change the banner".
 * Nothing else notices a new route that forgets it, so this does.
 *
 * It reads the source rather than calling each route, because a route that
 * forgot the check would also work fine when called by a test that signs in.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, it, expect } from 'vitest';

const DIR = resolve(__dirname, '..');

const routes = readdirSync(DIR).filter((name) => /\.ts$/.test(name));

/** Each exported handler with the source up to the next export. */
function handlers(source: string): { name: string; body: string }[] {
  const exportRe = /export\s+(?:const|async function|function)\s+([A-Z]+)\b/g;
  const found: { name: string; index: number }[] = [];
  let match: RegExpExecArray | null;
  while ((match = exportRe.exec(source)))
    found.push({ name: match[1], index: match.index });
  return found.map((h, i) => ({
    name: h.name,
    body: source.slice(h.index, found[i + 1]?.index ?? source.length),
  }));
}

describe('admin API routes check the session (plan 256)', () => {
  it('finds the routes it is meant to guard', () => {
    // If the folder moves, this fails instead of the guard going quiet
    expect(routes.length).toBeGreaterThanOrEqual(16);
    expect(routes).toContain('mark-shipped.ts');
  });

  for (const route of routes) {
    it(`${route} checks the session in every handler`, () => {
      const source = readFileSync(join(DIR, route), 'utf8');
      const found = handlers(source);
      expect(found.length).toBeGreaterThan(0);
      for (const { name, body } of found) {
        const check = body.search(/isAdminAuthenticated\s*\(/);
        expect(
          check,
          `${route} ${name} has no isAdminAuthenticated()`
        ).toBeGreaterThan(-1);
        // Before any work: no awaited call may come first (a body read, a Square call)
        const firstAwait = body.search(/\bawait\b/);
        expect(
          firstAwait === -1 || check < firstAwait,
          `${route} ${name} does work before checking the session`
        ).toBe(true);
      }
    });
  }
});

// Autosave, a new draft, photo upload and product search run many times while
// one post is written and would push real history out of the log (plan 257).
// Signing a video upload changes nothing on the site (plan 260).
// Counting waiting orders only reads (plan 264).
const NO_ACTIVITY = [
  'post-create.ts',
  'post-save.ts',
  'media-upload.ts',
  'product-search.ts',
  'video-signature.ts',
  'order-count.ts',
];

describe('admin API routes are recorded in the activity log (plan 253)', () => {
  for (const route of routes.filter((r) => !NO_ACTIVITY.includes(r))) {
    it(`${route} records what it did`, () => {
      const source = readFileSync(join(DIR, route), 'utf8');
      expect(source).toMatch(/recordActivity\s*\(/);
    });
  }

  for (const route of routes.filter((r) => NO_ACTIVITY.includes(r))) {
    it(`${route} stays out of the log`, () => {
      const source = readFileSync(join(DIR, route), 'utf8');
      expect(source).not.toMatch(/recordActivity\s*\(/);
    });
  }
});
