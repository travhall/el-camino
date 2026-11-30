// src/pages/api/admin/dismiss-order.ts
//
// Hides an order from the admin pending lists ("Hide" on a shipping or pickup
// card). Square is not modified. Accepts the `from` list to return to, and the
// customer's name so the Hidden orders list can show who the order was for.

import type { APIRoute } from 'astro';
import { isAdminAuthenticated, parseAdminFormData } from '@/lib/admin/auth';
import { recordActivity } from '@/lib/admin/activityLog';
import { shortId } from '@/lib/admin/orders';
import { dismissOrder } from '@/lib/admin/dismissedOrders';
import { returnPage } from '@/lib/admin/returnPage';
import {
  actionResult,
  unauthenticatedResult,
} from '@/lib/admin/actionResponse';

export const POST: APIRoute = async ({ request, cookies, redirect }) => {
  if (!isAdminAuthenticated(request, cookies)) {
    return unauthenticatedResult(request, redirect, '/admin/login');
  }

  const body = await parseAdminFormData(request);
  if (!body) return new Response('Invalid form data', { status: 400 });

  const orderId = (body.get('orderId') as string)?.trim();
  const from = returnPage(body.get('from'), '/admin/orders/pickups');
  const customerName =
    (body.get('customerName') as string | null)?.trim() || undefined;

  if (!orderId) return new Response('Missing orderId', { status: 400 });

  try {
    await dismissOrder(orderId, {
      customerName,
      from: from.split('/').pop(),
    });
  } catch (err) {
    console.error(`[dismiss-order] Failed to hide ${orderId}:`, err);
    return actionResult(request, redirect, `${from}?error=dismiss`, 500, {
      ok: false,
      error: 'dismiss',
      message: 'That order could not be hidden. Try again.',
    });
  }

  await recordActivity(cookies, {
    action: 'order.hide',
    target: shortId(orderId),
    summary: `Hid order #${shortId(orderId)} from the lists`,
  });
  return actionResult(request, redirect, `${from}?dismissed=1`, 200, {
    ok: true,
    orderId,
  });
};
