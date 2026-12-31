// src/pages/api/admin/mark-shipped.ts
//
// Marks a Square shipping order as fulfilled, then sends the customer a
// shipping confirmation email (with optional tracking number).
//
// Square enforces a strict state machine for SHIPMENT fulfillments:
//   PROPOSED → RESERVED → COMPLETED
// Jumping directly to COMPLETED is rejected, so we walk through each
// intermediate state. The version is re-fetched before every step because
// Square increments it on each successful update.

import type { APIRoute } from 'astro';
import { createHash } from 'node:crypto';
import { isAdminAuthenticated, parseAdminFormData } from '@/lib/admin/auth';
import { returnPage } from '@/lib/admin/returnPage';
import {
  actionResult,
  unauthenticatedResult,
} from '@/lib/admin/actionResponse';
import { squareClient } from '@/lib/square/client';
import { sendShippingConfirmation } from '@/lib/email/sender';
import { recordActivity } from '@/lib/admin/activityLog';
import { shortId } from '@/lib/admin/orders';
import { storeFailedEmail } from '@/lib/email/failedEmails';
import type { PendingOrderContact } from '@/lib/email/pendingOrders';
import type { Fulfillment, SquareError } from 'square-legacy';

const SHIPMENT_STATES = ['PROPOSED', 'RESERVED', 'COMPLETED'] as const;

// Square silently discards a retried update under a repeated idempotency key
// (confirmed against sandbox: the second call returns 200 with the cached
// first-call response — no error, no change applied). A key derived from the
// tracking payload itself makes each distinct correction its own operation,
// while an accidental double-submit of the same correction still dedupes.
function amendIdempotencyKey(
  orderId: string,
  trackingNumber: string | undefined,
  carrier: string | undefined
): string {
  const hash = createHash('sha256')
    .update(`${orderId}:${trackingNumber ?? ''}:${carrier ?? ''}`)
    .digest('hex')
    .slice(0, 32);
  return `amend-${hash}`;
}

export const POST: APIRoute = async ({ request, cookies, redirect }) => {
  // ── Auth check ────────────────────────────────────────────────────────────
  if (!isAdminAuthenticated(request, cookies)) {
    return unauthenticatedResult(
      request,
      redirect,
      '/admin/login?from=/admin/orders'
    );
  }

  // ── Parse form body ───────────────────────────────────────────────────────
  const body = await parseAdminFormData(request);
  if (!body) return new Response('Invalid form data', { status: 400 });

  const from = returnPage(body.get('from'));
  const orderId = (body.get('orderId') as string)?.trim();
  const trackingNumber =
    (body.get('trackingNumber') as string)?.trim() || undefined;
  const carrier = (body.get('carrier') as string)?.trim() || undefined;

  if (!orderId) return new Response('Missing orderId', { status: 400 });

  // ── Fetch the live order — get fulfillmentUid, current state, customer info ─
  let fulfillmentUid: string;
  let currentState: string;
  let locationId: string;
  let customerEmail: string;
  let customerName: string;
  let order: import('square-legacy').Order;

  try {
    const orderResult = await squareClient.orders.get({ orderId });
    if (!orderResult.order) throw new Error('Order not returned');
    order = orderResult.order;

    locationId = order.locationId ?? import.meta.env.PUBLIC_SQUARE_LOCATION_ID;

    // Accepts COMPLETED shipments too — the amend path below corrects
    // tracking on an already-shipped order. CANCELED is still excluded.
    const fulfillment = order.fulfillments?.find(
      (f: Fulfillment) => f.type === 'SHIPMENT' && f.state !== 'CANCELED'
    );
    if (!fulfillment?.uid)
      throw new Error('No active SHIPMENT fulfillment found');

    fulfillmentUid = fulfillment.uid;
    currentState = fulfillment.state ?? 'PROPOSED';

    const recipient = fulfillment.shipmentDetails?.recipient;
    if (!recipient?.emailAddress || !recipient?.displayName) {
      throw new Error('No customer email on shipment recipient');
    }
    customerEmail = recipient.emailAddress;
    customerName = recipient.displayName;
  } catch (err) {
    console.error(`[mark-shipped] Failed to retrieve order ${orderId}:`, err);
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('No customer email')) {
      return actionResult(request, redirect, `${from}?error=no-email`, 422, {
        ok: false,
        error: 'no-email',
        message:
          'No customer email on this order. Check Square for contact details.',
      });
    }
    return actionResult(request, redirect, `${from}?error=fetch`, 502, {
      ok: false,
      error: 'fetch',
      message: 'Could not retrieve that order from Square. Try again.',
    });
  }

  const contact: PendingOrderContact = {
    email: customerEmail,
    name: customerName,
    fulfillmentMethod: 'shipping',
  };

  // ── Amend path: correct tracking on an already-shipped order ──────────────
  // Distinct from the state walk below — it targets a fulfillment that's
  // already COMPLETED, so there's no state to walk. The customer is emailed
  // only when asked (`notify`): a second shipping email is the operator's call.
  if (currentState === 'COMPLETED') {
    try {
      await squareClient.orders.update({
        orderId,
        // Keyed on the tracking payload, not a fixed state — each distinct
        // correction is a distinct operation, while re-submitting the same
        // correction still dedupes.
        idempotencyKey: amendIdempotencyKey(orderId, trackingNumber, carrier),
        order: {
          locationId,
          version: order.version ?? 1,
          fulfillments: [
            {
              uid: fulfillmentUid,
              state: 'COMPLETED',
              shipmentDetails: {
                ...(trackingNumber ? { trackingNumber } : {}),
                ...(carrier ? { carrier } : {}),
              },
            },
          ],
        },
      });
    } catch (err) {
      const squareErrors = (err as SquareError)?.errors;
      const detail =
        squareErrors?.[0]?.detail ??
        squareErrors?.[0]?.code ??
        (err as Error)?.message ??
        'unknown';
      console.error(
        `[mark-shipped] Square amend failed for ${orderId}:`,
        JSON.stringify(err, null, 2)
      );
      return actionResult(
        request,
        redirect,
        `${from}?error=update&detail=${encodeURIComponent(detail)}`,
        502,
        {
          ok: false,
          error: 'update',
          message: `Square would not save this, so nothing changed. Reload and try again, or do it in Square. (${detail})`,
          detail,
        }
      );
    }

    if (body.get('notify') && trackingNumber) {
      let sent = true;
      try {
        await sendShippingConfirmation({
          order,
          contact,
          trackingNumber,
          carrier,
          corrected: true,
        });
      } catch (err) {
        sent = false;
        console.error(`[mark-shipped] Failed to email new tracking:`, err);
        await storeFailedEmail(orderId, order, contact, err, {
          emailType: 'shipping-confirmation',
          trackingNumber,
          carrier,
        }).catch((blobErr) => {
          console.error(
            `[mark-shipped] Failed to store retry record for ${orderId}:`,
            blobErr
          );
        });
      }
      await recordActivity(cookies, {
        action: 'order.tracking',
        target: shortId(orderId),
        summary: sent
          ? `Updated the tracking on order #${shortId(orderId)} and emailed the customer`
          : `Updated the tracking on order #${shortId(orderId)}; the customer email failed`,
      });
      const outcome = sent ? 'emailed' : 'email-failed';
      return actionResult(
        request,
        redirect,
        `${from}?tracking=${outcome}`,
        200,
        { ok: true, orderId, tracking: 'updated', emailSent: sent }
      );
    }

    // Not `shipped=1`: that banner says a confirmation email went out, and
    // this path sends none.
    await recordActivity(cookies, {
      action: 'order.tracking',
      target: shortId(orderId),
      summary: `Updated the tracking on order #${shortId(orderId)} (no email sent)`,
    });
    return actionResult(request, redirect, `${from}?tracking=updated`, 200, {
      ok: true,
      orderId,
      tracking: 'updated',
      emailSent: false,
      message: 'Tracking updated in Square. The customer was not emailed.',
    });
  }

  // ── Walk the state machine to COMPLETED ───────────────────────────────────
  // Square requires sequential transitions — skipping states is rejected.
  const currentIdx = SHIPMENT_STATES.indexOf(
    currentState as (typeof SHIPMENT_STATES)[number]
  );
  const targetIdx = SHIPMENT_STATES.indexOf('COMPLETED');
  const steps = SHIPMENT_STATES.slice(
    Math.max(currentIdx + 1, 0),
    targetIdx + 1
  );

  try {
    for (const targetState of steps) {
      // Re-fetch the version before each step — it increments on every update.
      const refreshed = await squareClient.orders.get({ orderId });
      if (!refreshed.order) throw new Error('Order not found on refresh');

      // Only attach tracking/carrier on the final COMPLETED transition.
      const shipmentDetails =
        targetState === 'COMPLETED' && (trackingNumber || carrier)
          ? {
              ...(trackingNumber ? { trackingNumber } : {}),
              ...(carrier ? { carrier } : {}),
            }
          : undefined;

      await squareClient.orders.update({
        orderId,
        // Stable idempotency key per state — safe to retry if a step fails.
        idempotencyKey: `shipped-${orderId}-${targetState}`,
        order: {
          locationId,
          version: refreshed.order.version ?? 1,
          fulfillments: [
            {
              uid: fulfillmentUid,
              state: targetState,
              ...(shipmentDetails ? { shipmentDetails } : {}),
            },
          ],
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
      `[mark-shipped] Square update failed for ${orderId}:`,
      JSON.stringify(err, null, 2)
    );
    return actionResult(
      request,
      redirect,
      `${from}?error=update&detail=${encodeURIComponent(detail)}`,
      502,
      {
        ok: false,
        error: 'update',
        message: `Square would not save this, so nothing changed. Reload and try again, or do it in Square. (${detail})`,
        detail,
      }
    );
  }

  // ── Send shipping confirmation to customer ────────────────────────────────
  try {
    await sendShippingConfirmation({ order, contact, trackingNumber, carrier });
    console.info(
      `[mark-shipped] Shipping confirmation sent for order ${orderId}`
    );
  } catch (err) {
    console.error(`[mark-shipped] Failed to send shipping confirmation:`, err);
    await storeFailedEmail(orderId, order, contact, err, {
      emailType: 'shipping-confirmation',
      trackingNumber,
      carrier,
    }).catch((blobErr) => {
      console.error(
        `[mark-shipped] Failed to store retry record for ${orderId}:`,
        blobErr
      );
    });
    await recordActivity(cookies, {
      action: 'order.ship',
      target: shortId(orderId),
      summary: `Marked order #${shortId(orderId)} shipped; the customer email failed`,
    });
    // No raw error in the URL: the retry record holds it, and Today
    // shows it in plain words.
    // The order IS shipped here, so this is a success with a warning (ok: true,
    // emailSent: false): the list removes the card and says where to retry.
    return actionResult(request, redirect, `${from}?error=email`, 200, {
      ok: true,
      orderId,
      emailSent: false,
      error: 'email',
      message:
        "The order was marked shipped, but the customer's email did not send. Send it again from Today.",
    });
  }

  await recordActivity(cookies, {
    action: 'order.ship',
    target: shortId(orderId),
    summary: `Marked order #${shortId(orderId)} shipped and emailed the customer`,
  });
  return actionResult(
    request,
    redirect,
    `${from}?shipped=1&shippedId=${orderId}`,
    200,
    { ok: true, orderId, emailSent: true }
  );
};
