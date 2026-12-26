import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import {
  adminSections,
  activeSection,
  activeItem,
  sectionHref,
  pageTitle,
  tabs,
} from '../navigation';

const allItems = adminSections.flatMap((section) =>
  section.items.map((item) => ({ section, item }))
);

describe('admin navigation tree', () => {
  it('has no duplicate hrefs or section ids', () => {
    const hrefs = allItems.map(({ item }) => item.href);
    expect(new Set(hrefs).size).toBe(hrefs.length);
    const ids = adminSections.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('keeps every href under /admin and every section non-empty', () => {
    for (const section of adminSections) {
      expect(section.items.length, section.id).toBeGreaterThan(0);
    }
    for (const { item } of allItems) {
      expect(item.href.startsWith('/admin')).toBe(true);
    }
  });

  it('puts the quiet (developer) section last', () => {
    const quiet = adminSections.map((s) => Boolean(s.quiet));
    const firstQuiet = quiet.indexOf(true);
    expect(firstQuiet).toBeGreaterThan(-1);
    expect(quiet.slice(firstQuiet).every(Boolean)).toBe(true);
  });

  it('has the four places, in order, ahead of the developer pages', () => {
    expect(adminSections.filter((s) => !s.quiet).map((s) => s.label)).toEqual([
      'Today',
      'Orders',
      'Posts',
      'Shop',
    ]);
  });

  it('draws tabs for Orders only', () => {
    const withTabs = adminSections
      .filter((s) => !s.quiet && tabs(s).length > 1)
      .map((s) => s.id);
    expect(withTabs).toEqual(['orders']);
  });

  it('lands each place on the page that lists the rest', () => {
    expect(adminSections.filter((s) => !s.quiet).map(sectionHref)).toEqual([
      '/admin',
      '/admin/orders/shipping',
      '/admin/content/posts',
      '/admin/shop',
    ]);
  });

  it('keeps the pages with no tab in the place they belong to', () => {
    for (const [path, id] of [
      ['/admin/activity', 'today'],
      ['/admin/content/news-setup', 'content'],
      ['/admin/content/sku-reference', 'content'],
      ['/admin/help/wordpress', 'content'],
      ['/admin/help/products', 'content'],
      ['/admin/help/square', 'storefront'],
      ['/admin/storefront/hours', 'storefront'],
    ]) {
      expect(activeSection(path)?.id, path).toBe(id);
      expect(activeItem(path)?.hidden, path).toBe(true);
    }
  });

  it('has no Performance and no Help section', () => {
    const ids = adminSections.map((s) => s.id);
    expect(ids).not.toContain('performance');
    expect(ids).not.toContain('help');
  });

  it('links a section to its first page', () => {
    expect(sectionHref(adminSections[1])).toBe('/admin/orders/shipping');
  });
});

describe('activeSection / activeItem', () => {
  it('resolves every page in the tree to exactly its own section and item', () => {
    for (const { section, item } of allItems) {
      expect(activeSection(item.href)?.id, item.href).toBe(section.id);
      expect(activeItem(item.href)?.href, item.href).toBe(item.href);
    }
  });

  it('does not let /admin match every admin URL', () => {
    expect(activeSection('/admin')?.id).toBe('today');
    expect(activeSection('/admin/nope')).toBeUndefined();
    expect(activeItem('/admin/nope')).toBeUndefined();
  });

  it('takes the longest matching prefix', () => {
    expect(activeItem('/admin/content/posts/preview/abc')?.href).toBe(
      '/admin/content/posts'
    );
  });

  it('ignores a trailing slash and keeps sub-paths in their section', () => {
    expect(activeSection('/admin/orders/shipping/')?.id).toBe('orders');
    expect(activeSection('/admin/orders/shipping/anything')?.id).toBe('orders');
  });

  it('does not match a path that only shares a name prefix', () => {
    expect(activeSection('/admin/orders/shipping-old')).toBeUndefined();
    expect(activeSection('/admin/shopping')).toBeUndefined();
  });

  it('puts pages by job, not by URL folder', () => {
    expect(activeSection('/admin/orders/back-in-stock')?.id).toBe('orders');
    expect(activeSection('/admin/storefront/hours')?.id).toBe('storefront');
    expect(activeSection('/admin/storefront/info')?.id).toBe('storefront');
    expect(activeSection('/admin/content/styleguide')?.id).toBe('dev');
    expect(activeSection('/admin/content/sku-reference')?.id).toBe('content');
    expect(activeItem('/admin/content/posts/preview/abc')?.label).toBe('Posts');
  });

  it('does not list the old URLs: they are redirect stubs, not pages', () => {
    for (const old of [
      '/admin/settings/hours',
      '/admin/settings/contact',
      '/admin/settings/social',
      '/admin/settings/navigation',
      '/admin/notifications/shop-status',
      '/admin/notifications/banner',
      '/admin/notifications/back-in-stock',
    ]) {
      expect(activeSection(old), old).toBeUndefined();
    }
  });

  it('returns nothing for pages outside the tree', () => {
    expect(activeSection('/admin/login')).toBeUndefined();
    expect(activeSection('/shop')).toBeUndefined();
    expect(activeSection('/')).toBeUndefined();
  });
});

describe('pageTitle', () => {
  it('builds "Page - Section - El Camino Admin"', () => {
    expect(pageTitle('To ship', '/admin/orders/shipping')).toBe(
      'To ship - Orders - El Camino Admin'
    );
  });

  it('does not repeat the section when it is the page name', () => {
    expect(pageTitle('Today', '/admin')).toBe('Today - El Camino Admin');
  });

  it('leaves the section out for pages outside the tree', () => {
    expect(pageTitle('Sign in', '/admin/login')).toBe(
      'Sign in - El Camino Admin'
    );
  });
});

// Every page under src/pages/admin must be reachable from the tree, or Tyler
// could only find it by typing the URL.
describe('admin pages are all reachable from the tree', () => {
  const pagesRoot = join(process.cwd(), 'src/pages/admin');

  function walk(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = join(dir, entry.name);
      return entry.isDirectory() ? walk(full) : [full];
    });
  }

  function routeOf(file: string): string {
    const rel = relative(pagesRoot, file).split(sep).join('/');
    const route = rel.replace(/\.astro$/, '').replace(/(^|\/)index$/, '');
    return route ? `/admin/${route}` : '/admin';
  }

  // A page whose body is empty can only redirect (`return Astro.redirect(...)`
  // in the frontmatter); nobody lands on it.
  function isRedirectOnly(file: string): boolean {
    const source = readFileSync(file, 'utf8');
    const body = source.replace(/^---[\s\S]*?\n---/, '').trim();
    return body === '';
  }

  const pages = walk(pagesRoot).filter((f) => f.endsWith('.astro'));

  it('finds the admin pages to check', () => {
    expect(pages.length).toBeGreaterThan(15);
  });

  // A page for one record (`[id]`) is reached from its list, which must be in
  // the tree.
  const underAList = (route: string) =>
    route.includes('/[') && Boolean(activeItem(route.split('/[')[0]));

  it('lists every real page in the tree', () => {
    const treeHrefs = new Set(allItems.map(({ item }) => item.href));
    const missing = pages
      .filter((f) => routeOf(f) !== '/admin/login' && !isRedirectOnly(f))
      .map(routeOf)
      .filter((route) => !treeHrefs.has(route) && !underAList(route));
    expect(missing).toEqual([]);
  });

  it('has no tree entry without a page', () => {
    const routes = new Set(pages.map(routeOf));
    const dangling = allItems
      .map(({ item }) => item.href)
      .filter((href) => !routes.has(href));
    expect(dangling).toEqual([]);
  });
});
