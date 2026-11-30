// src/lib/admin/dismissedOrders.ts
//
// Orders hidden from the admin pending lists ("Hide" on a shipping or pickup
// card). Used for test and sandbox orders, and for any order that can't be
// processed normally through Square (a bad email address, a locked order).
// This does not modify Square: it only affects what the admin lists show, and
// "Show again" (Archive, Hidden orders) brings an order back.
//
// One Netlify Blobs record per order, keyed by the Square order id, in the
// `admin-dismissed-orders` store:
//   { orderId, dismissedAt, customerName?, from? }
// The name and source list are only there so the Hidden orders list can say who
// an order was for without a Square call.
//
// Per-order keys (rather than one shared array) mean two quick dismissals cannot
// overwrite each other, and listing and restoring are single-key operations.
// Records do not expire: a hidden order stays hidden until someone shows it
// again, which is visible and reversible in the UI. (The earlier version kept
// one array in a BlobCache with a 90-day TTL that restarted on every write, so a
// hidden order that was still open in Square silently came back.)
//
// This talks to Blobs directly rather than through BlobCache, which is switched
// off in development, swallows write errors (a failed "Hide" would look like it
// worked) and keeps an in-memory tier that can serve a stale list for the full
// TTL.

import { getStore } from '@netlify/blobs';

export interface DismissedOrder {
  orderId: string;
  dismissedAt: string; // ISO timestamp
  customerName?: string;
  from?: string; // which list it was hidden from: 'shipping' | 'pickups'
}

const MAX_NAME_LENGTH = 100;

function getDismissedStore() {
  return getStore({ name: 'admin-dismissed-orders', consistency: 'strong' });
}

async function dismissedIds(): Promise<Set<string>> {
  const { blobs } = await getDismissedStore().list();
  return new Set(blobs.map((b) => b.key));
}

/**
 * Hide an order. Rejects if it cannot be saved, so the caller never reports a
 * success that did not happen.
 */
export async function dismissOrder(
  orderId: string,
  details?: { customerName?: string; from?: string }
): Promise<void> {
  const id = orderId?.trim();
  if (!id) throw new Error('dismissOrder: orderId is required');

  const record: DismissedOrder = {
    orderId: id,
    dismissedAt: new Date().toISOString(),
    customerName: details?.customerName?.trim().slice(0, MAX_NAME_LENGTH),
    from: details?.from,
  };
  await getDismissedStore().setJSON(id, record);
}

/** Show an order again. Harmless if it was not hidden. */
export async function undismissOrder(orderId: string): Promise<void> {
  await getDismissedStore().delete(orderId);
}

/**
 * Returns a copy of `orders` with any dismissed entries removed. If the store
 * cannot be read, every order is shown: an order wrongly visible is better than
 * an order wrongly hidden.
 */
export async function filterDismissed<T extends { orderId: string }>(
  orders: T[]
): Promise<T[]> {
  if (orders.length === 0) return [];
  try {
    const hidden = await dismissedIds();
    return orders.filter((o) => !hidden.has(o.orderId));
  } catch (err) {
    console.error(
      '[dismissedOrders] Could not read hidden orders; showing all:',
      err
    );
    return orders;
  }
}

/** Hidden orders, newest first. Each record is a separate read, so it is capped. */
export async function listDismissed(options?: {
  limit?: number;
}): Promise<DismissedOrder[]> {
  const store = getDismissedStore();
  const { blobs } = await store.list();
  const keys = blobs.map((b) => b.key).slice(0, options?.limit ?? 200);
  const records = await Promise.all(
    keys.map(
      (key) =>
        store.get(key, { type: 'json' }) as Promise<DismissedOrder | null>
    )
  );
  return records
    .filter((r): r is DismissedOrder => Boolean(r))
    .sort((a, b) => b.dismissedAt.localeCompare(a.dismissedAt));
}

/** How many orders are hidden. One list call, no per-record reads. */
export async function countDismissed(): Promise<number> {
  const { blobs } = await getDismissedStore().list();
  return blobs.length;
}
