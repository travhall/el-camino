// src/pages/api/admin/send-pickup-reminder.ts
//
// Sends a pickup reminder email to the customer for a pending pickup order.
// Returns JSON so the calling button can show inline feedback without a page reload.
// No Square state is mutated — this only sends an email.

import type { APIRoute } from 'astro';
import {
  isAdminAuthenticated,
  parseAdminFormData,
  unauthorizedResponse,
} from '@/lib/admin/auth';
import { squareClient } from '@/lib/square/client';
import { sendPickupReminderEmail } from '@/lib/email/sender';
import { recordActivity } from '@/lib/admin/activityLog';
import { shortId } from '@/lib/admin/orders';
import { variationOf } from '@/lib/square/lineItemLabel';
import type { Fulfillment, OrderLineItem } from 'square-legacy';

const STORE_TIMEZONE = 'America/Chicago';

function formatPickupAt(iso: string): string {
  return new Date(iso).toLocaleString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: STORE_TIMEZONE,
    timeZoneName: 'short',
  });
}

export const POST: APIRoute = async ({ request, cookies }) => {
  if (!isAdminAuthenticated(request, cookies)) {
    return unauthorizedResponse();
  }

  const body = await parseAdminFormData(request);
  if (!body)
    return new Response(JSON.stringify({ error: 'invalid_body' }), {
      status: 400,
    });
  const orderId = (body.get('orderId') as string)?.trim();

  if (!orderId) {
    return new Response(JSON.stringify({ error: 'missing_order_id' }), {
      status: 400,
    });
  }

  try {
    const orderResult = await squareClient.orders.get({ orderId });
    const order = orderResult.order;
    if (!order) throw new Error('Order not returned');

    const fulfillment = order.fulfillments?.find(
      (f: Fulfillment) =>
        f.type === 'PICKUP' && f.state !== 'COMPLETED' && f.state !== 'CANCELED'
    );
    if (!fulfillment) {
      return new Response(
        JSON.stringify({
          ok: false,
          error: 'no_active_pickup',
          message: 'This order is no longer an open pick up.',
        }),
        { status: 422 }
      );
    }

    const recipient = fulfillment.pickupDetails?.recipient;
    const email = recipient?.emailAddress;
    if (!email) {
      console.error(
        `[send-pickup-reminder] No email on fulfillment recipient for order ${orderId}`
      );
      return new Response(
        JSON.stringify({
          ok: false,
          error: 'no_email',
          message:
            'No customer email on this order. Check Square for contact details.',
        }),
        { status: 422 }
      );
    }

    const customerName = recipient.displayName ?? 'Customer';
    const pickupAtIso = fulfillment.pickupDetails?.pickupAt;
    const pickupAt = pickupAtIso ? formatPickupAt(pickupAtIso) : undefined;

    const items = (order.lineItems ?? [])
      .filter((li: OrderLineItem) => li.catalogObjectId)
      .map((li: OrderLineItem) => {
        const variation = variationOf(li);
        return {
          name: li.name ?? 'Item',
          ...(variation && { variation }),
          qty: li.quantity ?? '1',
        };
      });

    await sendPickupReminderEmail({
      to: email,
      customerName,
      orderId,
      items,
      pickupAt,
    });

    await recordActivity(cookies, {
      action: 'order.pickup-reminder',
      target: shortId(orderId),
      summary: `Sent a pickup reminder for order #${shortId(orderId)}`,
    });
    return new Response(JSON.stringify({ ok: true }), {
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[send-pickup-reminder] Error:', message, err);
    return new Response(
      JSON.stringify({
        ok: false,
        error: 'send_failed',
        detail: message,
        message: `The reminder email did not send. ${message}`,
      }),
      { status: 500 }
    );
  }
};
