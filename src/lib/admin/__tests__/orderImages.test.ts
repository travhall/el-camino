import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { AdminOrder } from '../orders';

const objects = vi.fn();
const urls = vi.fn();
vi.mock('@/lib/square/batchCatalog', () => ({
  batchGetCatalogObjects: (ids: string[]) => objects(ids),
}));
vi.mock('@/lib/square/imageUtils', () => ({
  batchGetImageUrls: (ids: string[]) => urls(ids),
}));

const { withItemImages } = await import('../orderImages');

const order = (...variationIds: (string | undefined)[]) =>
  ({
    items: variationIds.map((variationId) => ({
      name: 'Deck',
      qty: '1',
      ...(variationId && { variationId }),
    })),
  }) as unknown as AdminOrder;

const variation = (id: string, itemId: string, imageIds?: string[]) =>
  [
    id,
    {
      id,
      type: 'ITEM_VARIATION',
      itemVariationData: { itemId, imageIds },
    },
  ] as const;

beforeEach(() => {
  objects.mockReset();
  urls.mockReset();
  objects.mockImplementation(async (ids: string[]) => ({
    objects: new Map(
      [
        variation('OWN', 'I1', ['IMG_OWN']),
        variation('SHARED', 'I2'),
        variation('BARE', 'I3'),
        ['I2', { id: 'I2', type: 'ITEM', itemData: { imageIds: ['IMG_I2'] } }],
        ['I3', { id: 'I3', type: 'ITEM', itemData: {} }],
      ].filter(([id]) => ids.includes(id as string)) as [string, unknown][]
    ),
    failedIds: [],
  }));
  urls.mockImplementation(async (ids: string[]) =>
    Object.fromEntries(ids.map((id) => [id, `https://img/${id}`]))
  );
});

describe('withItemImages', () => {
  it("uses the Variation's photo, else its Item's, else none", async () => {
    const [found] = await withItemImages([
      order('OWN', 'SHARED', 'BARE', undefined),
    ]);

    expect(found.items.map((item) => item.image)).toEqual([
      'https://img/IMG_OWN',
      'https://img/IMG_I2',
      undefined,
      undefined,
    ]);
  });

  it('asks Square nothing for custom items alone', async () => {
    await withItemImages([order(undefined)]);

    expect(objects).not.toHaveBeenCalled();
  });

  it('keeps the orders when the photos cannot be read', async () => {
    objects.mockRejectedValue(new Error('down'));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const orders = [order('OWN')];

    expect(await withItemImages(orders)).toBe(orders);
    log.mockRestore();
  });
});
