import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Product } from '@/lib/square/types';

const fetchProducts = vi.fn();
const statuses = vi.fn();
vi.mock('@/lib/square/client', () => ({
  fetchProducts: () => fetchProducts(),
}));
vi.mock('@/lib/square/batchInventory', () => ({
  batchInventoryService: {
    getBatchInventoryStatus: (ids: string[]) => statuses(ids),
  },
}));

const { readCatalog, soldOutIds, stockCounts } = await import('../catalog');

const product = (
  id: string,
  variations: string[],
  over: Partial<Product> = {}
) =>
  ({
    id,
    variationId: variations[0] ?? `${id}-only`,
    variations: variations.map((variationId) => ({ variationId })),
    ...over,
  }) as Product;

/** Stock by Variation; one that is not named could not be read. */
const stock = (left: Record<string, number>) =>
  statuses.mockImplementation(
    async (ids: string[]) =>
      new Map(
        ids.map((id) => [
          id,
          {
            isOutOfStock: id in left && left[id] <= 0,
            totalQuantity: left[id] ?? 0,
            error: !(id in left),
          },
        ])
      )
  );

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('readCatalog', () => {
  it('gives the Products', async () => {
    fetchProducts.mockResolvedValue([product('A', ['a1'])]);
    expect(await readCatalog()).toHaveLength(1);
  });

  it('is empty, not an error, when the catalog cannot be read', async () => {
    fetchProducts.mockRejectedValue(new Error('Square is down'));
    expect(await readCatalog()).toEqual([]);
  });
});

describe('soldOutIds', () => {
  it('is a Product with no Variation left to buy', async () => {
    stock({ a1: 0, a2: 0, b1: 0, b2: 3, 'c-only': 0 });

    const sold = await soldOutIds([
      product('a', ['a1', 'a2']),
      product('b', ['b1', 'b2']),
      product('c', []),
    ]);

    expect([...sold]).toEqual(['a', 'c']);
    expect(statuses).toHaveBeenCalledTimes(1);
  });

  it('never calls a gift card sold out', async () => {
    stock({ g1: 0 });
    const sold = await soldOutIds([product('g', ['g1'], { isGiftCard: true })]);
    expect(sold.size).toBe(0);
  });

  it('does not say sold out for stock it could not read', async () => {
    stock({ a1: 0 });
    expect((await soldOutIds([product('a', ['a1', 'a2'])])).size).toBe(0);

    statuses.mockRejectedValue(new Error('Square is down'));
    expect((await soldOutIds([product('a', ['a1'])])).size).toBe(0);
  });
});

describe('stockCounts', () => {
  it('adds up what there is of each Product, from one read', async () => {
    stock({ a1: 2, a2: 3, b1: 0, 'c-only': -1 });

    const counts = await stockCounts([
      product('a', ['a1', 'a2']),
      product('b', ['b1']),
      product('c', []),
    ]);

    expect(Object.fromEntries(counts)).toEqual({ a: 5, b: 0, c: 0 });
    expect(statuses).toHaveBeenCalledTimes(1);
  });

  it('gives no number it does not know', async () => {
    stock({ a1: 4, g1: 9 });
    const counts = await stockCounts([
      product('a', ['a1', 'a2']),
      product('g', ['g1'], { isGiftCard: true }),
    ]);
    expect(counts.size).toBe(0);

    statuses.mockRejectedValue(new Error('Square is down'));
    expect((await stockCounts([product('a', ['a1'])])).size).toBe(0);
  });
});
