/**
 * A photo for each ordered item, so the right board comes off the wall. Square's
 * line items name a Variation and carry no picture: the Variation's own photo is
 * used, else its Item's.
 */
import type { CatalogObject } from 'square-legacy';
import { batchGetCatalogObjects } from '@/lib/square/batchCatalog';
import { batchGetImageUrls } from '@/lib/square/imageUtils';
import type { AdminOrder } from './orders';

type Variation = Extract<CatalogObject, { type: 'ITEM_VARIATION' }>;

/** Image URL by Variation id. One with no photo is absent. */
async function imagesFor(ids: string[]): Promise<Map<string, string>> {
  const { objects: found } = await batchGetCatalogObjects(ids);
  const variations = [...found.values()].filter(
    (object): object is Variation => object.type === 'ITEM_VARIATION'
  );
  const itemIds = variations.flatMap((variation) => {
    const data = variation.itemVariationData;
    return data?.imageIds?.length || !data?.itemId ? [] : [data.itemId];
  });
  const { objects: items } = await batchGetCatalogObjects([
    ...new Set(itemIds),
  ]);

  const imageIds = new Map<string, string>();
  for (const variation of variations) {
    const data = variation.itemVariationData;
    const item = data?.itemId ? items.get(data.itemId) : undefined;
    const imageId =
      data?.imageIds?.[0] ??
      (item?.type === 'ITEM' ? item.itemData?.imageIds?.[0] : undefined);
    if (variation.id && imageId) imageIds.set(variation.id, imageId);
  }
  const urls = await batchGetImageUrls([...imageIds.values()]);

  return new Map(
    [...imageIds].flatMap(([id, imageId]) =>
      urls[imageId] ? [[id, urls[imageId]] as const] : []
    )
  );
}

/**
 * The same orders with `image` on each item that has one. Never throws: the
 * orders matter more than their pictures.
 */
export async function withItemImages(
  orders: AdminOrder[]
): Promise<AdminOrder[]> {
  const ids = [
    ...new Set(
      orders.flatMap((order) =>
        order.items.flatMap((item) => item.variationId ?? [])
      )
    ),
  ];
  if (!ids.length) return orders;
  try {
    const images = await imagesFor(ids);
    return orders.map((order) => ({
      ...order,
      items: order.items.map((item) => {
        const image = item.variationId && images.get(item.variationId);
        return image ? { ...item, image } : item;
      }),
    }));
  } catch (error) {
    console.error('[admin/orders] Could not read item photos:', error);
    return orders;
  }
}
