// Rules for a cart line, shared by the cart drawer and the cart page.
import type { CartItem } from './types';
import { createSlug, createVariantSlug } from '@/lib/square/slugUtils';

/** What can actually be bought: a sold-out line stays in the cart, uncounted. */
export function buyableTotal(
  items: CartItem[],
  isSoldOut: (item: CartItem) => boolean
): number {
  return items
    .filter((item) => !isSoldOut(item))
    .reduce(
      (sum, item) =>
        sum + (item.saleInfo?.salePrice || item.price) * item.quantity,
      0
    );
}

/** The product page, with the choice that is in the cart selected. */
export function linePath(item: CartItem): string {
  const variant = item.variationName
    ? `?variant=${createVariantSlug(item.variationName)}`
    : '';
  return `/product/${createSlug(item.title)}${variant}`;
}
