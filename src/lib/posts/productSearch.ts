/** Finding Products for a post, and noticing the ones the shop no longer has. */
import type { Product } from '@/lib/square/types';
import { productIds } from './text';
import type { PostDoc } from './types';

const LIMIT = 20;

export interface ProductHit {
  id: string;
  name: string;
  price: number;
  image: string;
}

export const toHit = ({ id, title, price, image }: Product): ProductHit => ({
  id,
  name: title,
  price,
  image,
});

/** By title or brand, whatever the case. No words: the first of the catalog. */
export function searchProducts(products: Product[], q: string): ProductHit[] {
  const needle = q.trim().toLowerCase();
  return products
    .filter((product) =>
      [product.title, product.brand].some((field) =>
        field?.toLowerCase().includes(needle)
      )
    )
    .slice(0, LIMIT)
    .map(toHit);
}

/**
 * The Products a post picked that the catalog does not have. An empty catalog
 * is what a failed read looks like, so then nothing is missing.
 */
export function missingProductIds(doc: PostDoc, products: Product[]): string[] {
  if (!products.length) return [];
  const known = new Set(products.map((product) => product.id));
  return productIds(doc).filter((id) => !known.has(id));
}
