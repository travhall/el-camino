/** The catalog as posts read it. Server only. */
import { cardStock } from '@/lib/product/cardStock';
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

/**
 * The Products with no Variation left to buy. Gift cards are not counted, and
 * stock that could not be read is not called sold out.
 */
export async function soldOutIds(products: Product[]): Promise<Set<string>> {
  const stock = await cardStock(products);
  return new Set([...stock].filter(([, c]) => c.soldOut).map(([id]) => id));
}

/**
 * How many of each Product there are to buy. A Product is left out when that is
 * not known: a gift card, or a Variation whose stock could not be read.
 */
export async function stockCounts(
  products: Product[]
): Promise<Map<string, number>> {
  const counted = products
    .filter((product) => !product.isGiftCard)
    .map((product) => ({
      id: product.id,
      variations: product.variations?.length
        ? product.variations.map((variation) => variation.variationId)
        : [product.variationId],
    }));
  let stock: Awaited<
    ReturnType<typeof batchInventoryService.getBatchInventoryStatus>
  >;
  try {
    stock = await batchInventoryService.getBatchInventoryStatus(
      counted.flatMap(({ variations }) => variations)
    );
  } catch (error) {
    console.error('[posts] Could not read the stock:', error);
    return new Map();
  }
  return new Map(
    counted.flatMap(({ id, variations }) => {
      let total = 0;
      for (const variation of variations) {
        const status = stock.get(variation);
        if (status?.error !== false) return [];
        if (status.totalQuantity === undefined) return [];
        total += Math.max(0, status.totalQuantity);
      }
      return [[id, total] as const];
    })
  );
}
