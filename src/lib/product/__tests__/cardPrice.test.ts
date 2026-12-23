import { describe, it, expect } from 'vitest';
import type { Product } from '@/lib/square/types';
import { cardPrice } from '../cardPrice';

const product = (over: Partial<Product> = {}) =>
  ({ price: 25, variations: [], ...over }) as Product;
const variation = (price: number, saleInfo?: object) =>
  ({ price, saleInfo }) as NonNullable<Product['variations']>[number];

describe('cardPrice', () => {
  it('says the price', () => {
    expect(cardPrice(product())).toEqual({ price: '$25.00', original: null });
  });

  it('says the sale price and what it was', () => {
    const sale = { salePrice: 20, originalPrice: 25 };

    expect(cardPrice(product({ variations: [variation(25, sale)] }))).toEqual({
      price: '$20.00',
      original: '$25.00',
    });
  });

  it.each([
    [[10, 50], '$10.00–$50.00'],
    [[25, 25], '$25.00'],
    [[50], '$25.00'],
  ])('says %j on a gift card as %s', (amounts, shown) => {
    const card = product({
      isGiftCard: true,
      variations: amounts.map((price) => variation(price)),
    });

    expect(cardPrice(card).price).toBe(shown);
  });
});
