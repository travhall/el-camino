// src/pages/api/admin/product-search.ts
// Auth-gated: the Products the post editor's picker offers (`?q=`), and what
// its cards show of the ones already picked (`?ids=`).
// Not logged: see NO_ACTIVITY in auth-coverage.

import type { APIRoute } from 'astro';
import { unauthenticatedResult } from '@/lib/admin/actionResponse';
import { isAdminAuthenticated } from '@/lib/admin/auth';
import { json, POSTS_LOGIN } from '@/lib/posts/adminRoute';
import { readCatalog, soldOutIds, stockCounts } from '@/lib/posts/catalog';
import { searchProducts, toHit } from '@/lib/posts/productSearch';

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
  const byId = new Map(catalog.map((product) => [product.id, product]));
  const ids = url.searchParams.get('ids');
  if (ids !== null) {
    // One block holds no more than this.
    const picked = ids
      .split(',')
      .slice(0, 50)
      .flatMap((id) => byId.get(id) ?? []);
    const counts = await stockCounts(picked);
    return json(200, {
      ok: true,
      products: picked.map((product) => ({
        ...toHit(product),
        stock: counts.get(product.id) ?? null,
      })),
    });
  }
  const hits = searchProducts(catalog, url.searchParams.get('q') ?? '');
  const soldOut = await soldOutIds(hits.map((hit) => byId.get(hit.id)!));
  return json(200, {
    ok: true,
    products: hits.map((hit) => ({ ...hit, soldOut: soldOut.has(hit.id) })),
  });
};
