// src/lib/admin/readyEmails.ts
//
// Which pick ups have been sent the "your order is ready" email, so the row can
// say so and staff do not send it twice by accident. Square is not told.
//
// One Netlify Blobs record per order, keyed by the Square order id, in the
// `admin-ready-emails` store: { orderId, sentAt }. Removed when the order is
// marked picked up. Talks to Blobs directly, not through BlobCache, for the
// reasons given in dismissedOrders.ts.

import { getStore } from '@netlify/blobs';

interface ReadyEmail {
  orderId: string;
  sentAt: string; // ISO timestamp of the latest send
}

function getReadyStore() {
  return getStore({ name: 'admin-ready-emails', consistency: 'strong' });
}

/** Rejects if it cannot be saved. */
export async function recordReadyEmail(
  orderId: string,
  sentAt: string
): Promise<void> {
  const record: ReadyEmail = { orderId, sentAt };
  await getReadyStore().setJSON(orderId, record);
}

export async function clearReadyEmail(orderId: string): Promise<void> {
  await getReadyStore().delete(orderId);
}

/**
 * When each of these orders was last told it is ready; the rest are left out.
 * If the store cannot be read nothing is marked, and the list still loads.
 */
export async function readyEmailTimes(
  orderIds: string[]
): Promise<Map<string, string>> {
  if (orderIds.length === 0) return new Map();
  try {
    const store = getReadyStore();
    const { blobs } = await store.list();
    const sent = new Set(blobs.map((b) => b.key));
    const records = await Promise.all(
      orderIds
        .filter((id) => sent.has(id))
        .map(
          (id) => store.get(id, { type: 'json' }) as Promise<ReadyEmail | null>
        )
    );
    return new Map(
      records
        .filter((r): r is ReadyEmail => Boolean(r))
        .map((r) => [r.orderId, r.sentAt])
    );
  } catch (err) {
    console.error('[readyEmails] Could not read; marking nothing:', err);
    return new Map();
  }
}
