// src/pages/api/admin/restore-back-in-stock.ts
// Re-adds a set of back-in-stock subscriptions that were previously removed.
// Called by the client-side undo toast when an admin changes their mind.

import type { APIRoute } from 'astro';
import { isAdminAuthenticated } from '@/lib/admin/auth';
import { recordActivity } from '@/lib/admin/activityLog';
import { addSubscription, type BisSubscription } from '@/lib/backInStock';

export const POST: APIRoute = async ({ request, cookies }) => {
  if (!isAdminAuthenticated(request, cookies)) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
    });
  }

  let subscriptions: BisSubscription[];
  try {
    const body = await request.json();
    subscriptions = body.subscriptions;
    if (!Array.isArray(subscriptions) || subscriptions.length === 0) {
      return new Response(
        JSON.stringify({ error: 'No subscriptions provided' }),
        { status: 400 }
      );
    }
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON' }), {
      status: 400,
    });
  }

  await Promise.all(subscriptions.map((sub) => addSubscription(sub)));
  await recordActivity(cookies, {
    action: 'back-in-stock.restore',
    summary: `Brought back ${subscriptions.length} back-in-stock sign-up${subscriptions.length === 1 ? '' : 's'}`,
  });

  return new Response(JSON.stringify({ restored: subscriptions.length }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
};
