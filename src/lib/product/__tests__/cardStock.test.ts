import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Product } from '@/lib/square/types';

const statuses = vi.fn();
vi.mock('@/lib/square/batchInventory', () => ({
  batchInventoryService: {
    getBatchInventoryStatus: (ids: string[]) => statuses(ids),
  },
}));

const { cardStock } = await import('../cardStock');

/** A Product whose Variations are `id:name` pairs, in Square's order. */
const product = (id: string, names: string[], over: Partial<Product> = {}) =>
  ({
    id,
    variationId: `${id}0`,
    variations: names.map((name, at) => ({
      variationId: `${id}${at}`,
      name,
    })),
    ...over,
  }) as Product;

/** Stock by Variation; one that is not named could not be read. */
const stock = (left: Record<string, number>) =>
  statuses.mockImplementation(
    async (ids: string[]) =>
      new Map(
        ids.map((id) => [
          id,
          { isOutOfStock: id in left && left[id] <= 0, error: !(id in left) },
        ])
      )
  );

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('cardStock', () => {
  it('is not sold out when only the first size is gone', async () => {
    stock({ a0: 0, a1: 2, a2: 1 });
    const card = (await cardStock([product('a', ['S', 'M', 'L'])])).get('a');
    expect(card).toEqual({ soldOut: false, sizes: ['M', 'L'] });
  });

  it('is sold out, with no sizes, when every Variation is gone', async () => {
    stock({ a0: 0, a1: 0, b0: 0, b1: 4 });
    const cards = await cardStock([
      product('a', ['S', 'M']),
      product('b', ['S', 'M']),
    ]);
    expect(cards.get('a')).toEqual({ soldOut: true, sizes: [] });
    expect(cards.get('b')).toEqual({ soldOut: false, sizes: ['M'] });
    expect(statuses).toHaveBeenCalledTimes(1);
  });

  // parseVariationName files a lone S, M or L under `variant`, not `size`.
  it('knows letter sizes on their own', async () => {
    stock({ a0: 1, a1: 1, a2: 1, a3: 1, a4: 1 });
    const names = ['S', 'M', 'L', 'XL', '2XL'];
    const cards = await cardStock([product('a', names)]);
    expect(cards.get('a')!.sizes).toEqual(names);
  });

  it('names each size once, whatever the colour', async () => {
    stock({ a0: 1, a1: 1, a2: 0 });
    const names = ['M, Black', 'M, Red', 'L, Red'];
    const cards = await cardStock([product('a', names)]);
    expect(cards.get('a')!.sizes).toEqual(['M']);
  });

  it('has no sizes for Variations that are not sizes', async () => {
    stock({ a0: 1, b0: 1, b1: 1 });
    const cards = await cardStock([
      product('a', ['Regular']),
      product('b', ['Black', 'Red']),
    ]);
    expect(cards.get('a')!.sizes).toEqual([]);
    expect(cards.get('b')!.sizes).toEqual([]);
  });

  it('reads the one Variation of a Product listed without any', async () => {
    stock({ a0: 0 });
    const cards = await cardStock([product('a', [], { variations: [] })]);
    expect(cards.get('a')).toEqual({ soldOut: true, sizes: [] });
  });

  it('never calls a gift card sold out', async () => {
    stock({ g0: 0 });
    const cards = await cardStock([
      product('g', ['$25'], { isGiftCard: true }),
    ]);
    expect(cards.get('g')).toEqual({ soldOut: false, sizes: [] });
  });

  it('claims nothing for stock it could not read', async () => {
    stock({ a0: 0 });
    let cards = await cardStock([product('a', ['S', 'M'])]);
    expect(cards.get('a')).toEqual({ soldOut: false, sizes: [] });

    statuses.mockRejectedValue(new Error('Square is down'));
    cards = await cardStock([product('a', ['S'])]);
    expect(cards.get('a')).toEqual({ soldOut: false, sizes: [] });
  });
});
