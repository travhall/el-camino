/** The catalog as posts read it. Server only. */
import { batchInventoryService } from '@/lib/square/batchInventory';
import { fetchProducts } from '@/lib/square/client';
import type { Product } from '@/lib/square/types';

/**
 * The shop's Products. Empty when they could not be read (`fetchProducts`
 * answers a failure that way too), so never take empty for "none".
 */
export async function readCatalog(): Promise<Product[]> {
  try {
    return await fetchProducts();
  } catch (error) {
    console.error('[posts] Could not read the catalog:', error);
    return [];
  }
}

const variationIds = (product: Product) =>
  product.variations?.length
    ? product.variations.map((variation) => variation.variationId)
    : [product.variationId];

/**
 * The Products with no Variation left to buy. Gift cards are not counted, and
 * stock that could not be read is not called sold out.
 */
export async function soldOutIds(products: Product[]): Promise<Set<string>> {
  const counted = products.filter((product) => !product.isGiftCard);
  try {
    const stock = await batchInventoryService.getBatchInventoryStatus(
      counted.flatMap(variationIds)
    );
    return new Set(
      counted
        .filter((product) =>
          variationIds(product).every((id) => stock.get(id)?.isOutOfStock)
        )
        .map((product) => product.id)
    );
  } catch (error) {
    console.error('[posts] Could not read the stock:', error);
    return new Set();
  }
}
