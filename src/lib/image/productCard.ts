// The square photo on a product card. The card and a listing's preload of its
// first photo both read this.
import { squareSources } from './candidates';

/** One card per row on phones, then 2, 3, 4 and 5 (ProductGrid's columns) */
export const PRODUCT_CARD_IMAGE_SIZES =
  '(max-width: 639px) 100vw, (max-width: 1023px) 50vw, (max-width: 1279px) 25vw, (max-width: 1535px) 20vw, 15vw';

// Dense screens pick the larger photos, and their density hides the detail that
// harder compression loses
const CANDIDATES = [
  { width: 320, quality: 70 },
  { width: 640, quality: 50 },
  { width: 768, quality: 50 },
  { width: 1024, quality: 50 },
];

export const productCardSources = (url: string) =>
  squareSources(url, CANDIDATES);

export function productCardPreload(url: string) {
  const { avif, jpeg } = productCardSources(url);
  return {
    imagesrcset: avif ?? jpeg,
    imagesizes: PRODUCT_CARD_IMAGE_SIZES,
    type: avif ? 'image/avif' : undefined,
  };
}
