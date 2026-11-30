// src/lib/email/failedEmails.ts
// Stores failed webhook email delivery records in Netlify Blobs
// so the shop owner can surface and retry them from the admin UI.
import { getStore } from '@netlify/blobs';
import type { Order } from 'square-legacy';
import type { PendingOrderContact } from './pendingOrders';

export interface FailedEmailRecord {
  orderId: string;
  order: Order;
  contact: PendingOrderContact;
  failedAt: string; // ISO timestamp
  error: string; // error message (no stack traces)
  emailType?: 'order-confirmation' | 'shipping-confirmation'; // defaults to "order-confirmation" when absent, for backward compatibility with records stored before this field existed
  trackingNumber?: string;
  carrier?: string;
}

/**
 * The Square SDK returns money amounts as BigInt, which JSON.stringify (used by
 * the Blobs client) refuses. Cents fit a Number exactly, and the email
 * templates accept `bigint | number`, so store them as Numbers. Anything beyond
 * the safe-integer range is kept as a string rather than silently rounded.
 */
function toJsonSafe<T>(value: T): T {
  return JSON.parse(
    JSON.stringify(value, (_key, v) =>
      typeof v === 'bigint'
        ? v >= BigInt(Number.MIN_SAFE_INTEGER) &&
          v <= BigInt(Number.MAX_SAFE_INTEGER)
          ? Number(v)
          : v.toString()
        : v
    )
  );
}

function getFailedEmailsStore() {
  return getStore({ name: 'failed-emails', consistency: 'strong' });
}

export async function storeFailedEmail(
  orderId: string,
  order: Order,
  contact: PendingOrderContact,
  error: unknown,
  options?: {
    emailType?: 'order-confirmation' | 'shipping-confirmation';
    trackingNumber?: string;
    carrier?: string;
  }
): Promise<void> {
  const store = getFailedEmailsStore();
  const record: FailedEmailRecord = {
    orderId,
    order: toJsonSafe(order),
    contact,
    failedAt: new Date().toISOString(),
    error: error instanceof Error ? error.message : String(error),
    emailType: options?.emailType ?? 'order-confirmation',
    trackingNumber: options?.trackingNumber,
    carrier: options?.carrier,
  };
  await store.setJSON(orderId, record);
}

export async function getFailedEmail(
  orderId: string
): Promise<FailedEmailRecord | null> {
  const store = getFailedEmailsStore();
  return await store.get(orderId, { type: 'json' });
}

/**
 * All failed-email records, or the first `limit` of them. Each record is a
 * separate Blobs read, so callers that only need to show a page of them pass a
 * limit; callers that only need the number use `countFailedEmails`.
 */
export async function listFailedEmails(options?: {
  limit?: number;
}): Promise<FailedEmailRecord[]> {
  const store = getFailedEmailsStore();
  const { blobs } = await store.list();
  const keys = blobs.map((b) => b.key);
  const wanted =
    options?.limit === undefined ? keys : keys.slice(0, options.limit);
  const records = await Promise.all(
    wanted.map(
      (key) => store.get(key, { type: 'json' }) as Promise<FailedEmailRecord>
    )
  );
  return records.filter(Boolean);
}

/** How many records are waiting. One list call, no per-record reads. */
export async function countFailedEmails(): Promise<number> {
  const store = getFailedEmailsStore();
  const { blobs } = await store.list();
  return blobs.length;
}

export async function deleteFailedEmail(orderId: string): Promise<void> {
  const store = getFailedEmailsStore();
  await store.delete(orderId);
}
