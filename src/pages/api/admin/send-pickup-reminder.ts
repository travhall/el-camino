// src/pages/api/admin/send-pickup-reminder.ts
//
// Tells the customer their pickup order is ready, or reminds one already told
// (`kind`). Nothing sends either on its own: staff press the button on the row.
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
import { formatPickupAt, shortId, toldLabel } from '@/lib/admin/orders';
import { getReadyEmail, recordReadyEmail } from '@/lib/admin/readyEmails';
import { variationOf } from '@/lib/square/lineItemLabel';
import type { Fulfillment, OrderLineItem } from 'square-legacy';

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

  // A page from before reminders sends none: it can only mean "ready"
  const kind = (body.get('kind') as string | null) ?? 'ready';
  if (kind !== 'ready' && kind !== 'reminder') {
    return new Response(JSON.stringify({ error: 'unknown_kind' }), {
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

    // A page left open since before the first send must not send it again. If
    // the mark cannot be read, send: the question was already asked and answered
    const earlier = await getReadyEmail(orderId).catch((err) => {
      console.error(`[send-pickup-reminder] Mark unread: ${orderId}`, err);
      return null;
    });
    if (kind === 'ready' && earlier) {
      const readyOn = formatPickupAt(earlier.sentAt);
      return new Response(
        JSON.stringify({
          ok: false,
          error: 'already_told',
          message: `Already told them on ${readyOn}. Nothing was sent.`,
          readyOn,
          remindedOn: earlier.remindedAt
            ? formatPickupAt(earlier.remindedAt)
            : undefined,
          tag: toldLabel(earlier.sentAt, earlier.remindedAt),
        }),
        { status: 409 }
      );
    }

    await sendPickupReminderEmail({
      to: email,
      customerName,
      orderId,
      items,
      variant: kind,
    });

    // The email has gone, so a failed save is reported, not treated as a failure
    const now = new Date().toISOString();
    let saved = true;
    try {
      await recordReadyEmail(orderId, now, kind);
    } catch (err) {
      saved = false;
      console.error(`[send-pickup-reminder] Sent, not marked: ${orderId}`, err);
    }

    const readyAt = kind === 'ready' ? now : (earlier?.sentAt ?? now);
    const remindedAt = kind === 'reminder' ? now : undefined;

    await recordActivity(cookies, {
      action: 'order.pickup-reminder',
      target: shortId(orderId),
      summary:
        kind === 'reminder'
          ? `Emailed a pickup reminder for order #${shortId(orderId)}`
          : `Emailed that order #${shortId(orderId)} is ready for pickup`,
    });
    return new Response(
      JSON.stringify({
        ok: true,
        saved,
        kind,
        readyOn: formatPickupAt(readyAt),
        remindedOn: remindedAt ? formatPickupAt(remindedAt) : undefined,
        tag: toldLabel(readyAt, remindedAt),
      }),
      {
        headers: { 'Content-Type': 'application/json' },
      }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[send-pickup-reminder] Error:', message, err);
    return new Response(
      JSON.stringify({
        ok: false,
        error: 'send_failed',
        detail: message,
        message: `The email did not send. ${message}`,
      }),
      { status: 500 }
    );
  }
};
