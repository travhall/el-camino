// src/pages/api/admin/mark-pickedup.ts
//
// Marks a Square pickup order fulfillment as COMPLETED (customer collected).
//
// Square enforces a strict state machine for PICKUP fulfillments:
//   PROPOSED → RESERVED → PREPARED → COMPLETED
// Jumping directly to COMPLETED is rejected, so we walk through each
// intermediate state. The version is re-fetched before every step because
// Square increments it on each successful update.

import type { APIRoute } from 'astro';
import { isAdminAuthenticated, parseAdminFormData } from '@/lib/admin/auth';
import { recordActivity } from '@/lib/admin/activityLog';
import { shortId } from '@/lib/admin/orders';
import { clearReadyEmail } from '@/lib/admin/readyEmails';
import { squareClient } from '@/lib/square/client';
import {
  actionResult,
  unauthenticatedResult,
} from '@/lib/admin/actionResponse';
import type { Fulfillment, SquareError } from 'square-legacy';

const PICKUP_STATES = [
  'PROPOSED',
  'RESERVED',
  'PREPARED',
  'COMPLETED',
] as const;

export const POST: APIRoute = async ({ request, cookies, redirect }) => {
  if (!isAdminAuthenticated(request, cookies)) {
    return unauthenticatedResult(
      request,
      redirect,
      '/admin/login?from=/admin/orders/pickups'
    );
  }

  const body = await parseAdminFormData(request);
  if (!body) return new Response('Invalid form data', { status: 400 });
  const orderId = (body.get('orderId') as string)?.trim();

  if (!orderId) return new Response('Missing orderId', { status: 400 });

  // Fetch the live order to get current fulfillment state and UID.
  let fulfillmentUid: string;
  let currentState: string;
  let locationId: string;

  try {
    const orderResult = await squareClient.orders.get({ orderId });
    const order = orderResult.order;
    if (!order) throw new Error('Order not returned');

    locationId = order.locationId ?? import.meta.env.PUBLIC_SQUARE_LOCATION_ID;

    const fulfillment = order.fulfillments?.find(
      (f: Fulfillment) =>
        f.type === 'PICKUP' && f.state !== 'COMPLETED' && f.state !== 'CANCELED'
    );
    if (!fulfillment?.uid)
      throw new Error('No active PICKUP fulfillment found');

    fulfillmentUid = fulfillment.uid;
    currentState = fulfillment.state ?? 'PROPOSED';
  } catch (err) {
    console.error(`[mark-pickedup] Failed to retrieve order ${orderId}:`, err);
    return actionResult(
      request,
      redirect,
      '/admin/orders/pickups?error=fetch',
      502,
      {
        ok: false,
        error: 'fetch',
        message: 'Could not retrieve that order from Square. Try again.',
      }
    );
  }

  // Walk through each required intermediate state to reach COMPLETED.
  // Square requires sequential transitions — skipping states is rejected.
  const currentIdx = PICKUP_STATES.indexOf(
    currentState as (typeof PICKUP_STATES)[number]
  );
  const targetIdx = PICKUP_STATES.indexOf('COMPLETED');
  const steps = PICKUP_STATES.slice(Math.max(currentIdx + 1, 0), targetIdx + 1);

  try {
    for (const targetState of steps) {
      // Re-fetch the version before each step — it increments on every update.
      const refreshed = await squareClient.orders.get({ orderId });
      if (!refreshed.order) throw new Error('Order not found on refresh');

      await squareClient.orders.update({
        orderId,
        // Stable idempotency key per state — safe to retry if a step fails.
        idempotencyKey: `pickedup-${orderId}-${targetState}`,
        order: {
          locationId,
          version: refreshed.order.version ?? 1,
          fulfillments: [{ uid: fulfillmentUid, state: targetState }],
        },
      });
    }
  } catch (err) {
    const squareErrors = (err as SquareError)?.errors;
    const detail =
      squareErrors?.[0]?.detail ??
      squareErrors?.[0]?.code ??
      (err as Error)?.message ??
      'unknown';
    console.error(
      `[mark-pickedup] Square update failed for ${orderId}:`,
      JSON.stringify(err, null, 2)
    );
    return actionResult(
      request,
      redirect,
      `/admin/orders/pickups?error=update&detail=${encodeURIComponent(detail)}`,
      502,
      {
        ok: false,
        error: 'update',
        message: `Square rejected the update. ${detail}`,
        detail,
      }
    );
  }

  // Tidying only: the order is picked up whether or not this works
  try {
    await clearReadyEmail(orderId);
  } catch (err) {
    console.error(`[mark-pickedup] Ready mark left behind: ${orderId}`, err);
  }

  await recordActivity(cookies, {
    action: 'order.pickup',
    target: shortId(orderId),
    summary: `Marked order #${shortId(orderId)} picked up`,
  });
  return actionResult(
    request,
    redirect,
    `/admin/orders/pickups?completed=1&completedId=${orderId}`,
    200,
    { ok: true, orderId }
  );
};
