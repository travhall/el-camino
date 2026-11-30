// src/pages/api/admin/retry-failed-emails.ts
// Admin endpoint to list and retry failed webhook email deliveries.
import type { APIRoute } from 'astro';
import { isAdminAuthenticated, unauthorizedResponse } from '@/lib/admin/auth';
import { recordActivity } from '@/lib/admin/activityLog';
import { shortId } from '@/lib/admin/orders';
import {
  listFailedEmails,
  getFailedEmail,
  deleteFailedEmail,
} from '@/lib/email/failedEmails';
import {
  sendOrderConfirmation,
  sendShippingConfirmation,
} from '@/lib/email/sender';

// GET: list all failed email delivery records
export const GET: APIRoute = async ({ request, cookies }) => {
  if (!isAdminAuthenticated(request, cookies)) {
    return unauthorizedResponse();
  }
  const failed = await listFailedEmails();
  return new Response(JSON.stringify({ success: true, failed }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
};

// POST: retry a specific failed email by orderId
export const POST: APIRoute = async ({ request, cookies }) => {
  if (!isAdminAuthenticated(request, cookies)) {
    return unauthorizedResponse();
  }
  const { orderId } = await request.json();
  if (!orderId) {
    return new Response(JSON.stringify({ error: 'Missing orderId' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const record = await getFailedEmail(orderId);
  if (!record) {
    return new Response(JSON.stringify({ error: 'Not found' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  try {
    if (record.emailType === 'shipping-confirmation') {
      await sendShippingConfirmation({
        order: record.order,
        contact: record.contact,
        trackingNumber: record.trackingNumber,
        carrier: record.carrier,
      });
    } else {
      await sendOrderConfirmation({
        order: record.order,
        contact: record.contact,
      });
    }
    await deleteFailedEmail(orderId);
    await recordActivity(cookies, {
      action: 'email.retry',
      target: shortId(orderId),
      summary: `Re-sent the failed email for order #${shortId(orderId)}`,
    });
    return new Response(JSON.stringify({ success: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({
        success: false,
        error: err instanceof Error ? err.message : String(err),
      }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};

// DELETE: discard a failed email record without sending anything ("Mark as
// handled": the customer was emailed by hand, or the address was wrong).
export const DELETE: APIRoute = async ({ request, cookies }) => {
  if (!isAdminAuthenticated(request, cookies)) {
    return unauthorizedResponse();
  }
  const json = (body: object, status: number) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });

  const { orderId } = await request.json().catch(() => ({}));
  if (!orderId) return json({ error: 'Missing orderId' }, 400);

  try {
    const record = await getFailedEmail(orderId);
    if (!record) return json({ error: 'Not found' }, 404);
    await deleteFailedEmail(orderId);
    await recordActivity(cookies, {
      action: 'email.handled',
      target: shortId(orderId),
      summary: `Marked the failed email for order #${shortId(orderId)} as handled`,
    });
    return json({ success: true }, 200);
  } catch (err) {
    return json(
      {
        success: false,
        error: err instanceof Error ? err.message : String(err),
      },
      500
    );
  }
};
