// src/pages/api/admin/remove-back-in-stock.ts
// Silently removes everyone waiting on one size of a product without
// sending any notification emails. Used when a product is discontinued
// or won't be restocked.
//
// Accepts both form POST (redirect) and fetch (JSON) requests.
// JSON callers receive the removed subscriber list so the client can undo.

import type { APIRoute } from 'astro';
import { isAdminAuthenticated, parseAdminFormData } from '@/lib/admin/auth';
import { recordActivity } from '@/lib/admin/activityLog';
import { removeSubscriptionsForVariation } from '@/lib/backInStock';

export const POST: APIRoute = async ({ request, cookies, redirect }) => {
  if (!isAdminAuthenticated(request, cookies)) {
    const isJson = request.headers.get('accept')?.includes('application/json');
    if (isJson)
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
      });
    return redirect('/admin/login?from=/admin/orders/back-in-stock');
  }

  const isJson = request.headers.get('accept')?.includes('application/json');

  const body = await parseAdminFormData(request);
  if (!body) return new Response('Invalid form data', { status: 400 });
  const productId = (body.get('productId') as string)?.trim();

  if (!productId) return new Response('Missing productId', { status: 400 });

  const variationId = (body.get('variationId') as string | null)?.trim() ?? '';

  const removed = await removeSubscriptionsForVariation(productId, variationId);
  await recordActivity(cookies, {
    action: 'back-in-stock.remove',
    summary: `Cleared ${removed.length} back-in-stock sign-up${removed.length === 1 ? '' : 's'} for one size`,
  });

  if (isJson) {
    return new Response(JSON.stringify({ removed }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  return redirect(`/admin/orders/back-in-stock?removed=${removed.length}`);
};
