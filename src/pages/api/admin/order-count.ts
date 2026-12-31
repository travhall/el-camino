// src/pages/api/admin/order-count.ts
// How many orders are waiting, for the number on the Orders tab. The page asks
// after it has loaded, so a slow Square never holds up a screen.
// Not logged: it only reads (see NO_ACTIVITY in auth-coverage).

import type { APIRoute } from 'astro';
import { unauthenticatedResult } from '@/lib/admin/actionResponse';
import { isAdminAuthenticated } from '@/lib/admin/auth';
import { loadOrderQueue } from '@/lib/admin/today';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

export const GET: APIRoute = async ({ request, cookies, redirect }) => {
  if (!isAdminAuthenticated(request, cookies)) {
    return unauthenticatedResult(request, redirect, '/admin/login');
  }
  try {
    const [ship, pickup] = await Promise.all([
      loadOrderQueue('shipping'),
      loadOrderQueue('pickup'),
    ]);
    return json(200, {
      ok: true,
      count: ship.count + pickup.count,
      shipping: ship.count,
      pickup: pickup.count,
    });
  } catch (err) {
    console.error('[order-count] Could not count orders:', err);
    return json(503, { ok: false });
  }
};
