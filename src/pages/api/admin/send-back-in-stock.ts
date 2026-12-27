// src/pages/api/admin/send-back-in-stock.ts
// Sends back-in-stock notification emails to everyone waiting on one size of a
// product and removes their entries from the blob store.

import type { APIRoute } from 'astro';
import { isAdminAuthenticated, parseAdminFormData } from '@/lib/admin/auth';
import { recordActivity } from '@/lib/admin/activityLog';
import {
  getSubscriptionsForVariation,
  removeSubscription,
} from '@/lib/backInStock';
import { checkBulkInventory } from '@/lib/square/inventory';
import { sendBackInStockNotification } from '@/lib/email/sender';

function toAbsoluteUrl(url: string, origin: string): string {
  if (!url) return origin;
  try {
    // If already absolute this is a no-op; if relative it resolves against origin
    return new URL(url, origin).href;
  } catch {
    return origin;
  }
}

export const POST: APIRoute = async ({ request, cookies, redirect }) => {
  if (!isAdminAuthenticated(request, cookies)) {
    return redirect('/admin/login?from=/admin/orders/back-in-stock');
  }

  const body = await parseAdminFormData(request);
  if (!body) return new Response('Invalid form data', { status: 400 });
  const productId = (body.get('productId') as string)?.trim();

  if (!productId) return new Response('Missing productId', { status: 400 });

  // Empty for signups that recorded no size.
  const variationId = (body.get('variationId') as string | null)?.trim() ?? '';

  // Today sends the same form and wants its answer on Today.
  const back =
    body.get('from') === '/admin' ? '/admin' : '/admin/orders/back-in-stock';

  const subscribers = await getSubscriptionsForVariation(
    productId,
    variationId
  );
  if (subscribers.length === 0) {
    return redirect(`${back}?error=none`);
  }

  // The email says it is back, so it must be buyable. Unknown stock counts as 0.
  if (variationId) {
    const stock = await checkBulkInventory([variationId]);
    if (!((stock[variationId] ?? 0) > 0)) {
      return redirect(`${back}?error=stock`);
    }
  }

  const siteOrigin = new URL(request.url).origin;
  let sent = 0;
  let failed = 0;

  for (const sub of subscribers) {
    try {
      await sendBackInStockNotification({
        email: sub.email,
        // productTitle already includes the human-readable variation name
        // (e.g. "Baker 8.38 Tyson Deck") — don't pass variationId separately
        // or it gets appended again as raw Square ID
        productName: sub.productTitle,
        // Resolve against current origin so old relative URLs still work
        productUrl: toAbsoluteUrl(sub.productUrl, siteOrigin),
      });
      await removeSubscription(sub);
      sent++;
    } catch (err) {
      // Log full error detail so the server-side logs surface Resend's rejection reason
      // (e.g. unverified domain, sandbox mode restriction, invalid address).
      const detail = err instanceof Error ? err.message : String(err);
      console.error(`[send-back-in-stock] Failed for ${sub.email}: ${detail}`);
      failed++;
    }
  }

  await recordActivity(cookies, {
    action: 'back-in-stock.send',
    summary: `Emailed ${sent} back-in-stock sign-up${sent === 1 ? '' : 's'} for ${subscribers[0].productTitle}${failed > 0 ? ` (${failed} failed)` : ''}`,
  });
  const params = new URLSearchParams({ sent: String(sent) });
  if (failed > 0) params.set('failed', String(failed));
  return redirect(`${back}?${params}`);
};
