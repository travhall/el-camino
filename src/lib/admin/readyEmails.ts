// src/lib/admin/readyEmails.ts
//
// Which pick ups have been sent the "your order is ready" email, and a reminder
// after it, so the row can say so and staff do not send the same one twice by
// accident. Square is not told.
//
// One Netlify Blobs record per order, keyed by the Square order id, in the
// `admin-ready-emails` store: { orderId, sentAt, remindedAt? }. Removed when
// the order is marked picked up. Talks to Blobs directly, not through
// BlobCache, for the reasons given in dismissedOrders.ts.

import { getStore } from '@netlify/blobs';
import type { PickupEmailKind } from './pickupEmail';

export interface ReadyEmail {
  orderId: string;
  sentAt: string; // ISO timestamp of the ready email
  remindedAt?: string; // ISO timestamp of the latest reminder
}

function getReadyStore() {
  return getStore({ name: 'admin-ready-emails', consistency: 'strong' });
}

/** The mark for one order, or null. Rejects if the store cannot be read. */
export async function getReadyEmail(
  orderId: string
): Promise<ReadyEmail | null> {
  const record = await getReadyStore().get(orderId, { type: 'json' });
  return (record as ReadyEmail | null) ?? null;
}

/**
 * A reminder keeps when the order was ready. With no ready mark to keep (its
 * save failed), the reminder stands for both. Rejects if it cannot be saved.
 */
export async function recordReadyEmail(
  orderId: string,
  at: string,
  kind: PickupEmailKind = 'ready'
): Promise<void> {
  const record: ReadyEmail =
    kind === 'ready'
      ? { orderId, sentAt: at }
      : {
          orderId,
          sentAt: (await getReadyEmail(orderId))?.sentAt ?? at,
          remindedAt: at,
        };
  await getReadyStore().setJSON(orderId, record);
}

export async function clearReadyEmail(orderId: string): Promise<void> {
  await getReadyStore().delete(orderId);
}

/**
 * The marks for these orders; an order not told is left out.
 * If the store cannot be read nothing is marked, and the list still loads.
 */
export async function readyEmails(
  orderIds: string[]
): Promise<Map<string, ReadyEmail>> {
  if (orderIds.length === 0) return new Map();
  try {
    const { blobs } = await getReadyStore().list();
    const marked = new Set(blobs.map((b) => b.key));
    const records = await Promise.all(
      orderIds.filter((id) => marked.has(id)).map(getReadyEmail)
    );
    return new Map(
      records
        .filter((r): r is ReadyEmail => Boolean(r))
        .map((r) => [r.orderId, r])
    );
  } catch (err) {
    console.error('[readyEmails] Could not read; marking nothing:', err);
    return new Map();
  }
}
