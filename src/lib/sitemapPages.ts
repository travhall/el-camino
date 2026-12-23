// Builds the list of dynamic routes (products, categories) for
// @astrojs/sitemap's `customPages` option. Imported with a top-level
// `await` from astro.config.mjs, which runs in a raw Node ESM context
// *before* Vite (and this project's `@/` alias) exists — so this file and
// everything it imports must avoid the `@/` alias entirely. That's why this
// duplicates small pieces of logic (slug generation) from src/lib/square/
// instead of importing them. If either slug function changes in
// src/lib/square/slugUtils.ts or categories.ts, update the copies below too.
//
// News posts and tags are not here: they are published without a build, so
// pages/sitemap-news.xml.ts lists them at request time.

import { SquareClient, SquareEnvironment } from 'square-legacy';
import type { CatalogObject } from 'square-legacy';
import { SITE_ORIGIN } from './siteOrigin.ts';

const SITE = SITE_ORIGIN; // same constant astro.config.mjs passes as `site`

const squareEnv =
  process.env.PUBLIC_SQUARE_ENVIRONMENT === 'production'
    ? SquareEnvironment.Production
    : SquareEnvironment.Sandbox; // defaults to sandbox if env var is absent

const client = new SquareClient({
  token: process.env.SQUARE_ACCESS_TOKEN ?? '',
  environment: squareEnv,
});

// Duplicated from src/lib/square/slugUtils.ts createSlug — PRODUCT slugs only.
function createProductSlug(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .substring(0, 50);
}

// Duplicated from src/lib/square/categories.ts createSlug — CATEGORY slugs only.
// NOT the same algorithm as createProductSlug — do not merge them.
function createCategorySlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^\w\s-]/g, '')
    .replace(/[\s_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

async function fetchAllProductPages(): Promise<string[]> {
  const pages: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await client.catalog.list({ types: 'ITEM', cursor });
    for (const item of page.data ?? []) {
      const title = item.type === 'ITEM' ? item.itemData?.name : undefined;
      if (title) pages.push(`${SITE}/product/${createProductSlug(title)}`);
    }
    cursor = (page.response as unknown as { cursor?: string }).cursor;
  } while (cursor);
  return pages;
}

async function fetchAllCategoryPages(): Promise<string[]> {
  const page = await client.catalog.list({ types: 'CATEGORY' });
  const raw = (page.data ?? []).filter(
    (item): item is CatalogObject.Category => item.type === 'CATEGORY'
  );

  type Cat = {
    id: string;
    slug: string;
    isTopLevel: boolean;
    parentId?: string;
  };
  const categories: Cat[] = raw.map((item) => ({
    id: item.id ?? '',
    slug: createCategorySlug(item.categoryData?.name || ''),
    isTopLevel: item.categoryData?.isTopLevel || false,
    parentId: item.categoryData?.parentCategory?.id,
  }));
  const byId = new Map(categories.map((c) => [c.id, c]));

  const pages: string[] = [];
  for (const cat of categories) {
    if (cat.isTopLevel) {
      pages.push(`${SITE}/category/${cat.slug}`);
    } else if (cat.parentId && byId.has(cat.parentId)) {
      const parent = byId.get(cat.parentId)!;
      pages.push(`${SITE}/category/${parent.slug}/${cat.slug}`);
    }
  }
  return pages;
}

export async function buildSitemapPages(): Promise<string[]> {
  const [products, categories] = await Promise.all([
    fetchAllProductPages(),
    fetchAllCategoryPages(),
  ]);

  return [...products, ...categories];
}
