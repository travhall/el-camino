/** The price a Product is listed at, on a card or a row. */
import { MoneyUtils } from '@/lib/square/money';
import type { Product } from '@/lib/square/types';

const money = (amount: number) =>
  MoneyUtils.format(MoneyUtils.fromFloat(amount));

export function cardPrice(product: Product) {
  // Sale pricing is the default (first) variation's.
  const sale = product.variations?.[0]?.saleInfo;
  // A gift card with several amounts says the range.
  const amounts = product.isGiftCard
    ? (product.variations ?? []).map((v) => v.price).filter((p) => p > 0)
    : [];
  const [min, max] = [Math.min(...amounts), Math.max(...amounts)];
  const price =
    amounts.length < 2
      ? money(sale ? sale.salePrice : product.price)
      : min === max
        ? money(min)
        : `${money(min)}–${money(max)}`;
  return { price, original: sale ? money(sale.originalPrice) : null };
}
