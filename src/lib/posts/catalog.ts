/** The catalog as posts read it. Server only. */
import { cardStock } from '@/lib/product/cardStock';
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
