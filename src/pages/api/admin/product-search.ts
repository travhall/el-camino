// src/pages/api/admin/product-search.ts
// Auth-gated: the Products the post editor's picker offers.
// Not logged: see NO_ACTIVITY in auth-coverage.

import type { APIRoute } from 'astro';
import { unauthenticatedResult } from '@/lib/admin/actionResponse';
import { isAdminAuthenticated } from '@/lib/admin/auth';
import { json, POSTS_LOGIN } from '@/lib/posts/adminRoute';
import { readCatalog, soldOutIds } from '@/lib/posts/catalog';
import { searchProducts } from '@/lib/posts/productSearch';

export const GET: APIRoute = async ({ request, cookies, redirect, url }) => {
  if (!isAdminAuthenticated(request, cookies)) {
    return unauthenticatedResult(request, redirect, POSTS_LOGIN);
  }

  const catalog = await readCatalog();
  // Not "nothing matches": the writer would think the Product was gone.
  if (!catalog.length) {
    return json(503, {
      ok: false,
      message: 'The Products could not be loaded. Try again.',
    });
  }
  const hits = searchProducts(catalog, url.searchParams.get('q') ?? '');
  const byId = new Map(catalog.map((product) => [product.id, product]));
  const soldOut = await soldOutIds(hits.map((hit) => byId.get(hit.id)!));
  return json(200, {
    ok: true,
    products: hits.map((hit) => ({ ...hit, soldOut: soldOut.has(hit.id) })),
  });
};
