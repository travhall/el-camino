/** Offering Products to a post, and noticing the ones the shop no longer has. */
import type { CategoryHierarchy, Product } from '@/lib/square/types';
import { productIds } from './text';
import type { PostDoc } from './types';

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

/** What the picker is offered of each Product, to filter on the page. */
export interface PickerProduct extends ProductHit {
  brand: string;
  categories: string[];
  soldOut: boolean;
}

export interface PickerCategory {
  id: string;
  name: string;
}

export const toPickerProduct = (
  product: Product,
  soldOut: ReadonlySet<string>
): PickerProduct => ({
  ...toHit(product),
  brand: product.brand ?? '',
  categories: product.categories ?? [],
  soldOut: soldOut.has(product.id),
});

/**
 * The shop's categories as one row, in its own order: the subcategories, or
 * the top one where it has none. Only those a Product is filed under.
 */
export function pickerCategories(
  hierarchy: CategoryHierarchy[],
  products: Product[]
): PickerCategory[] {
  const used = new Set(products.flatMap((product) => product.categories ?? []));
  return hierarchy
    .flatMap(({ category, subcategories }) =>
      subcategories.length ? subcategories : [category]
    )
    .filter(({ id }) => used.has(id))
    .map(({ id, name }) => ({ id, name }));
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
