import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CHAPTERS, GUIDE, guideFor } from '../guide';
import { helpFor } from '../help';
import { adminSections } from '../navigation';

const DIR = 'src/components/admin/guide';
const text = readdirSync(DIR)
  .map((file) => readFileSync(join(DIR, file), 'utf8'))
  .join('\n');
const ids = [...text.matchAll(/<(?:h3|Chapter)\s+id="([^"]+)"/g)].map(
  (m) => m[1]
);

describe('the user guide', () => {
  it('writes every chapter once, and no id twice', () => {
    for (const { id } of CHAPTERS) expect(ids, id).toContain(id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('only links to headings it has', () => {
    const links = [...text.matchAll(/['"]#([a-z-]+)['"]/g)].map((m) => m[1]);
    expect(links.length).toBeGreaterThan(20);
    for (const link of links) expect(ids, link).toContain(link);
  });

  it('uses every picture it keeps', () => {
    const kept = readdirSync('src/assets/guide')
      .filter((file) => file.endsWith('.webp'))
      .map((file) => file.replace('.webp', ''));
    const used = [...text.matchAll(/<Shot\s+name="([^"]+)"/g)].map((m) => m[1]);
    expect([...new Set(used)].sort()).toEqual(kept.sort());
  });

  it('opens at the screen the help is about', () => {
    const paths = adminSections
      .flatMap((section) => section.items.map((item) => item.href))
      .filter((path) => helpFor(path) && path !== '/admin/content/news-setup');
    for (const path of [...paths, '/admin/content/posts/abc']) {
      const [page, anchor] = guideFor(path).split('#');
      expect(page).toBe(GUIDE);
      expect(ids, path).toContain(anchor);
    }
    expect(guideFor('/admin/shop/')).toBe(guideFor('/admin/shop'));
    expect(guideFor('/admin/content/news-setup')).toBe(GUIDE);
  });
});
