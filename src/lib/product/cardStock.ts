/** What a product card says about stock. Server only. */
import { batchInventoryService } from '@/lib/square/batchInventory';
import type { Product } from '@/lib/square/types';
import { parseVariationName } from '@/lib/square/variationParser';

export interface CardStock {
  soldOut: boolean;
  /** Sizes there is stock of, in Square's order. */
  sizes: string[];
}

/** S, M, L, XS, XXL, 3XL: `parseVariationName` misses most of these alone. */
const LETTER_SIZE = /^(x*[sl]|m|\d+xl)$/i;

function sizeOf({ name, attributes }: { name: string; attributes?: object }) {
  const parsed = (attributes ?? parseVariationName(name)) as Record<
    string,
    string | undefined
  >;
  if (parsed.size) return parsed.size;
  return parsed.variant && LETTER_SIZE.test(parsed.variant)
    ? parsed.variant
    : undefined;
}

const variationsOf = (product: Product) =>
  product.variations?.length
    ? product.variations
    : [{ variationId: product.variationId, name: '', attributes: undefined }];

/**
 * Every Product's card stock, from one batched read. Stock that could not be
 * read claims nothing: not sold out, and no size offered. Gift cards are not
 * counted.
 */
export async function cardStock(
  products: Product[]
): Promise<Map<string, CardStock>> {
  const counted = products.filter((product) => !product.isGiftCard);
  let stock: Awaited<
    ReturnType<typeof batchInventoryService.getBatchInventoryStatus>
  > = new Map();
  try {
    stock = await batchInventoryService.getBatchInventoryStatus(
      counted.flatMap((product) =>
        variationsOf(product).map((variation) => variation.variationId)
      )
    );
  } catch (error) {
    console.error('[cards] Could not read the stock:', error);
  }

  return new Map(
    products.map((product) => {
      if (product.isGiftCard) {
        return [product.id, { soldOut: false, sizes: [] }];
      }
      const variations = variationsOf(product);
      const sizes = variations.flatMap((variation) => {
        const status = stock.get(variation.variationId);
        if (!status || status.error || status.isOutOfStock) return [];
        const size = sizeOf(variation);
        return size ? [size] : [];
      });
      return [
        product.id,
        {
          soldOut: variations.every(
            (variation) => stock.get(variation.variationId)?.isOutOfStock
          ),
          sizes: [...new Set(sizes)],
        },
      ];
    })
  );
}
