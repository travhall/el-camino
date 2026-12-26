// src/lib/backInStock.ts
// Stores and retrieves back-in-stock email subscriptions using Netlify Blobs.
// A signup is for one size (variation), keyed `{productId}/{variationId}/{email}`,
// so one person can wait on several sizes and a restock emails only that size's
// people. Signups stored before sizes were separated are keyed
// `{productId}/{email}`; they are still listed and removed.

import { getStore } from '@netlify/blobs';
import { BlobCache } from '@/lib/cache/blobCache';

export interface BisSubscription {
  email: string;
  productId: string;
  productTitle: string;
  variationId: string;
  productUrl: string;
  submittedAt: string;
}

function store() {
  return getStore({
    name: 'back-in-stock-subscriptions',
    consistency: 'strong',
  });
}

export type SubscriptionRef = Pick<
  BisSubscription,
  'productId' | 'variationId' | 'email'
>;

function key({ productId, variationId, email }: SubscriptionRef) {
  for (const id of [productId, variationId]) {
    if (id?.includes('/') || id?.includes('\\')) {
      throw new Error(`Invalid id for blob key: ${id}`);
    }
  }
  return [productId, variationId, email.toLowerCase().trim()]
    .filter(Boolean)
    .join('/');
}

/** The key of this signup's pre-size record, if that record is for this size. */
async function legacyKeyFor(ref: SubscriptionRef): Promise<string | null> {
  if (!ref.variationId) return null;
  const legacy = key({ ...ref, variationId: '' });
  const record = (await store().get(legacy, {
    type: 'json',
  })) as BisSubscription | null;
  return record?.variationId === ref.variationId ? legacy : null;
}

export async function addSubscription(sub: BisSubscription): Promise<void> {
  await store().setJSON(key(sub), sub);
  await summariesCache.delete(SUMMARIES_KEY);
}

export async function isAlreadySubscribed(
  productId: string,
  variationId: string,
  email: string
): Promise<boolean> {
  const ref = { productId, variationId, email };
  if ((await store().get(key(ref))) !== null) return true;
  return (await legacyKeyFor(ref)) !== null;
}

export async function getSubscriptionsForProduct(
  productId: string
): Promise<BisSubscription[]> {
  const { blobs } = await store().list({ prefix: `${productId}/` });
  const results = await Promise.all(
    blobs.map(
      (b) =>
        store().get(b.key, { type: 'json' }) as Promise<BisSubscription | null>
    )
  );
  return results.filter((s): s is BisSubscription => s !== null);
}

export async function getSubscriptionsForVariation(
  productId: string,
  variationId: string
): Promise<BisSubscription[]> {
  const subs = await getSubscriptionsForProduct(productId);
  return subs.filter((s) => (s.variationId ?? '') === variationId);
}

export async function removeSubscription(ref: SubscriptionRef): Promise<void> {
  await store().delete(key(ref));
  const legacy = await legacyKeyFor(ref);
  if (legacy) await store().delete(legacy);
  await summariesCache.delete(SUMMARIES_KEY);
}

export async function removeSubscriptionsForVariation(
  productId: string,
  variationId: string
): Promise<BisSubscription[]> {
  const subs = await getSubscriptionsForVariation(productId, variationId);
  await Promise.all(subs.map(removeSubscription));
  return subs;
}

/** The people waiting on one size of one product. */
export interface ProductSummary {
  productId: string;
  variationId: string;
  productTitle: string;
  productUrl: string;
  count: number;
  subscribers: Array<{ email: string; submittedAt: string }>;
}

const summariesCache = new BlobCache<ProductSummary[]>(
  'bis-summaries',
  300, // 5 min — matches wordpressCache's TTL choice for a similar admin-facing aggregate
  'back-in-stock-summaries-cache'
);
// Renamed when summaries went per size, so a cached old shape is never read.
const SUMMARIES_KEY = 'by-size';

export async function getAllProductSummaries(): Promise<ProductSummary[]> {
  return summariesCache.getOrCompute(SUMMARIES_KEY, async () => {
    const { blobs } = await store().list();
    const map = new Map<string, ProductSummary>();

    await Promise.all(
      blobs.map(async (b) => {
        const sub = (await store().get(b.key, {
          type: 'json',
        })) as BisSubscription | null;
        if (!sub) return;
        const variationId = sub.variationId ?? '';
        const group = `${sub.productId}/${variationId}`;
        if (!map.has(group)) {
          map.set(group, {
            productId: sub.productId,
            variationId,
            productTitle: sub.productTitle,
            productUrl: sub.productUrl,
            count: 0,
            subscribers: [],
          });
        }
        const entry = map.get(group)!;
        entry.count++;
        entry.subscribers.push({
          email: sub.email,
          submittedAt: sub.submittedAt,
        });
      })
    );

    // Sort sizes by subscriber count descending; subscribers by signup date ascending
    const summaries = [...map.values()].sort((a, b) => b.count - a.count);
    summaries.forEach((s) =>
      s.subscribers.sort((a, b) => a.submittedAt.localeCompare(b.submittedAt))
    );
    return summaries;
  });
}
