/**
 * backInStock.ts — caching behavior for getAllProductSummaries()
 * Covers Plan 115: cache hit avoids re-reading the subscription store, and
 * each mutator invalidates the cache so the next read reflects the change.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { BisSubscription } from '../backInStock';

const mockSubStore = {
  get: vi.fn(),
  set: vi.fn(),
  setJSON: vi.fn(),
  delete: vi.fn(),
  list: vi.fn(),
};

const mockCacheStore = {
  get: vi.fn(),
  set: vi.fn(),
  delete: vi.fn(),
  list: vi.fn(),
};

vi.mock('@netlify/blobs', () => ({
  getStore: vi.fn((arg: string | { name: string }) => {
    const name = typeof arg === 'string' ? arg : arg.name;
    return name === 'back-in-stock-subscriptions'
      ? mockSubStore
      : mockCacheStore;
  }),
}));

function blobKey(productId: string, email: string) {
  return `${productId}/${email.toLowerCase().trim()}`;
}

const subA: BisSubscription = {
  email: 'a@example.com',
  productId: 'PROD1',
  productTitle: 'Baker Deck',
  variationId: 'VAR1',
  productUrl: '/product/baker-deck',
  submittedAt: '2026-01-01T00:00:00Z',
};

const subB: BisSubscription = {
  email: 'b@example.com',
  productId: 'PROD1',
  productTitle: 'Baker Deck',
  variationId: 'VAR1',
  productUrl: '/product/baker-deck',
  submittedAt: '2026-01-02T00:00:00Z',
};

/** A store that behaves like Blobs, for tests about which record is which. */
function useMemoryStore(seed: Record<string, BisSubscription> = {}) {
  const data = new Map(Object.entries(seed));
  mockSubStore.get.mockImplementation(async (k: string) => data.get(k) ?? null);
  mockSubStore.setJSON.mockImplementation(
    async (k: string, v: BisSubscription) => void data.set(k, v)
  );
  mockSubStore.delete.mockImplementation(
    async (k: string) => void data.delete(k)
  );
  mockSubStore.list.mockImplementation(
    async (options?: { prefix?: string }) => ({
      blobs: [...data.keys()]
        .filter((k) => k.startsWith(options?.prefix ?? ''))
        .map((k) => ({ key: k })),
    })
  );
  return data;
}

// summariesCache is a module-level singleton with its own in-memory fallback
// cache — reset modules between tests so each test starts with a fresh cache.
async function loadBackInStock() {
  return await import('../backInStock');
}

describe('backInStock — key() path-separator guard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
    mockCacheStore.get.mockResolvedValue(undefined);
    mockCacheStore.set.mockResolvedValue(undefined);
    mockCacheStore.delete.mockResolvedValue(undefined);
  });

  it('throws when productId contains a path separator', async () => {
    const { addSubscription } = await loadBackInStock();
    await expect(
      addSubscription({ ...subA, productId: 'a/b' })
    ).rejects.toThrow();
    await expect(
      addSubscription({ ...subA, productId: 'a\\b' })
    ).rejects.toThrow();
  });

  it('keys a signup by product, size and email', async () => {
    const { addSubscription } = await loadBackInStock();
    await addSubscription(subA);
    expect(mockSubStore.setJSON).toHaveBeenCalledWith(
      'PROD1/VAR1/a@example.com',
      subA
    );
  });
});

describe('backInStock — getAllProductSummaries caching', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
    mockCacheStore.get.mockResolvedValue(undefined);
    mockCacheStore.set.mockResolvedValue(undefined);
    mockCacheStore.delete.mockResolvedValue(undefined);
  });

  it('serves the second call from cache without re-reading the subscription store', async () => {
    const { getAllProductSummaries } = await loadBackInStock();

    mockSubStore.list.mockResolvedValue({
      blobs: [{ key: blobKey(subA.productId, subA.email) }],
    });
    mockSubStore.get.mockResolvedValue(subA);

    const first = await getAllProductSummaries();
    const second = await getAllProductSummaries();

    expect(first).toEqual(second);
    expect(mockSubStore.list).toHaveBeenCalledTimes(1);
    expect(mockSubStore.get).toHaveBeenCalledTimes(1);
  });

  it('invalidates the cache on addSubscription so the next read reflects the new subscriber', async () => {
    const { addSubscription, getAllProductSummaries } = await loadBackInStock();

    mockSubStore.list.mockResolvedValueOnce({
      blobs: [{ key: blobKey(subA.productId, subA.email) }],
    });
    mockSubStore.get.mockResolvedValueOnce(subA);

    const first = await getAllProductSummaries();
    expect(first[0].count).toBe(1);

    mockSubStore.list.mockResolvedValueOnce({
      blobs: [
        { key: blobKey(subA.productId, subA.email) },
        { key: blobKey(subB.productId, subB.email) },
      ],
    });
    mockSubStore.get.mockResolvedValueOnce(subA).mockResolvedValueOnce(subB);

    await addSubscription(subB);

    const second = await getAllProductSummaries();
    expect(second[0].count).toBe(2);
  });

  it('invalidates the cache on removeSubscription so the next read reflects the removal', async () => {
    const { removeSubscription, getAllProductSummaries } =
      await loadBackInStock();

    mockSubStore.list.mockResolvedValueOnce({
      blobs: [
        { key: blobKey(subA.productId, subA.email) },
        { key: blobKey(subB.productId, subB.email) },
      ],
    });
    mockSubStore.get.mockResolvedValueOnce(subA).mockResolvedValueOnce(subB);

    const first = await getAllProductSummaries();
    expect(first[0].count).toBe(2);

    mockSubStore.list.mockResolvedValueOnce({
      blobs: [{ key: blobKey(subA.productId, subA.email) }],
    });
    mockSubStore.get.mockResolvedValueOnce(subA);

    await removeSubscription(subB);

    const second = await getAllProductSummaries();
    expect(second[0].count).toBe(1);
  });

  it('invalidates the cache on removeSubscriptionsForVariation so the next read is empty', async () => {
    const { removeSubscriptionsForVariation, getAllProductSummaries } =
      await loadBackInStock();

    mockSubStore.list.mockResolvedValueOnce({
      blobs: [{ key: blobKey(subA.productId, subA.email) }],
    });
    mockSubStore.get.mockResolvedValueOnce(subA);

    const first = await getAllProductSummaries();
    expect(first).toHaveLength(1);

    mockSubStore.list.mockResolvedValueOnce({
      blobs: [{ key: blobKey(subA.productId, subA.email) }],
    });
    mockSubStore.get.mockResolvedValueOnce(subA);
    mockSubStore.list.mockResolvedValueOnce({ blobs: [] });

    await removeSubscriptionsForVariation(subA.productId, subA.variationId);

    const second = await getAllProductSummaries();
    expect(second).toHaveLength(0);
  });
});

describe('backInStock — one list per size', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
    mockCacheStore.get.mockResolvedValue(undefined);
    mockCacheStore.set.mockResolvedValue(undefined);
    mockCacheStore.delete.mockResolvedValue(undefined);
  });

  const sizeM = { ...subA, variationId: 'VAR_M', productTitle: 'Tee — M' };
  const sizeL = { ...subA, variationId: 'VAR_L', productTitle: 'Tee — L' };

  it('records the same person once for each size', async () => {
    useMemoryStore();
    const bis = await loadBackInStock();

    await bis.addSubscription(sizeM);
    expect(await bis.isAlreadySubscribed('PROD1', 'VAR_M', subA.email)).toBe(
      true
    );
    expect(await bis.isAlreadySubscribed('PROD1', 'VAR_L', subA.email)).toBe(
      false
    );
    await bis.addSubscription(sizeL);

    expect(await bis.getSubscriptionsForProduct('PROD1')).toHaveLength(2);
  });

  it('summarizes each size separately, under its own title', async () => {
    useMemoryStore();
    const bis = await loadBackInStock();
    await bis.addSubscription(sizeM);
    await bis.addSubscription({ ...sizeL, email: subB.email });
    await bis.addSubscription(sizeL);

    const summaries = await bis.getAllProductSummaries();

    expect(
      summaries.map((s) => [s.variationId, s.productTitle, s.count])
    ).toEqual([
      ['VAR_L', 'Tee — L', 2],
      ['VAR_M', 'Tee — M', 1],
    ]);
  });

  it('removes one size and leaves the others', async () => {
    useMemoryStore();
    const bis = await loadBackInStock();
    await bis.addSubscription(sizeM);
    await bis.addSubscription(sizeL);

    const removed = await bis.removeSubscriptionsForVariation('PROD1', 'VAR_M');

    expect(removed).toEqual([sizeM]);
    expect(await bis.getSubscriptionsForProduct('PROD1')).toEqual([sizeL]);
  });

  it('still finds and removes a signup stored before sizes were separated', async () => {
    const data = useMemoryStore({ 'PROD1/a@example.com': sizeM });
    const bis = await loadBackInStock();

    expect(await bis.isAlreadySubscribed('PROD1', 'VAR_M', subA.email)).toBe(
      true
    );
    expect(await bis.isAlreadySubscribed('PROD1', 'VAR_L', subA.email)).toBe(
      false
    );
    await bis.removeSubscription(sizeL);
    expect(data.size).toBe(1);
    await bis.removeSubscription(sizeM);
    expect(data.size).toBe(0);
  });
});
