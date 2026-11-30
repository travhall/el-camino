// src/pages/api/admin/undismiss-order.ts
//
// Brings a hidden order back ("Show again" in Archive, Hidden orders). It
// reappears in Shipping or Pick Ups if it is still open in Square. Square is
// not modified.

import type { APIRoute } from 'astro';
import { isAdminAuthenticated, parseAdminFormData } from '@/lib/admin/auth';
import { recordActivity } from '@/lib/admin/activityLog';
import { shortId } from '@/lib/admin/orders';
import { undismissOrder } from '@/lib/admin/dismissedOrders';
import { returnPage } from '@/lib/admin/returnPage';

export const POST: APIRoute = async ({ request, cookies, redirect }) => {
  if (!isAdminAuthenticated(request, cookies)) {
    return redirect('/admin/login');
  }

  const body = await parseAdminFormData(request);
  if (!body) return new Response('Invalid form data', { status: 400 });

  const orderId = (body.get('orderId') as string)?.trim();
  const from = returnPage(body.get('from'), '/admin/orders/archive');

  if (!orderId) return new Response('Missing orderId', { status: 400 });

  try {
    await undismissOrder(orderId);
  } catch (err) {
    console.error(`[undismiss-order] Failed to restore ${orderId}:`, err);
    return redirect(`${from}?error=restore`);
  }

  await recordActivity(cookies, {
    action: 'order.show-again',
    target: shortId(orderId),
    summary: `Showed order #${shortId(orderId)} in the lists again`,
  });
  return redirect(`${from}?restored=1`);
};
