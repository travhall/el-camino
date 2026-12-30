import { describe, it, expect } from 'vitest';
import { helpFor } from '../help';
import { adminSections } from '../navigation';

const WITH_HELP = [
  '/admin',
  ...adminSections
    .filter((s) => s.id === 'orders')
    .flatMap((s) => s.items.map((i) => i.href)),
  '/admin/content/posts',
  '/admin/shop',
  '/admin/storefront/hours',
  '/admin/storefront/banner',
  '/admin/storefront/info',
  '/admin/storefront/navigation',
];

describe('helpFor', () => {
  it.each(WITH_HELP)('has two to five short lines for %s', (path) => {
    const help = helpFor(path)!;
    expect(help.title).toBeTruthy();
    expect(help.lines.length).toBeGreaterThanOrEqual(2);
    expect(help.lines.length).toBeLessThanOrEqual(5);
    for (const line of help.lines) expect(line.length).toBeLessThan(140);
  });

  it('helps with any post in the editor', () => {
    expect(helpFor('/admin/content/posts/abc')?.title).toBe('Writing a post');
  });

  it('ignores a trailing slash', () => {
    expect(helpFor('/admin/shop/')).toEqual(helpFor('/admin/shop'));
  });

  it('has nothing to say on a page it was not written for', () => {
    for (const path of [
      '/admin/login',
      '/admin/content/styleguide',
      '/admin/content/posts/preview/abc',
    ]) {
      expect(helpFor(path), path).toBeNull();
    }
  });
});
