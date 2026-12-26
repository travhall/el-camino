// Fills copies of the tile (RecentlyViewed.astro renders them as templates)
// with what this browser has seen.
import { EL_CAMINO_LOGO_DATA_URI } from '@/lib/constants/assets';
import { toNetlifyImageCDN } from '@/lib/image/netlifyImageCDN';
import type { RecentlyViewedItem } from '@/lib/product/recentlyViewed';
import { MoneyUtils } from '@/lib/square/money';
import type { SaleInfo } from '@/lib/square/types';

/** The most one stock request takes. */
const MAX_STOCK_IDS = 50;

const idsOf = (item: RecentlyViewedItem) =>
  item.variationIds?.length ? item.variationIds : [item.variationId];

/** What to ask the stock of. Gift cards are not counted. */
export const stockIds = (items: RecentlyViewedItem[]) =>
  [...new Set(items.filter((item) => !item.isGiftCard).flatMap(idsOf))].slice(
    0,
    MAX_STOCK_IDS
  );

/** Every size out. Stock that could not be read claims nothing. */
export const isSoldOut = (
  item: RecentlyViewedItem,
  inStock: Record<string, boolean>
) => !item.isGiftCard && idsOf(item).every((id) => inStock[id] === false);

const money = (amount: number) =>
  MoneyUtils.format(MoneyUtils.fromFloat(amount));

export function buildCard(
  page: Document,
  item: RecentlyViewedItem,
  { soldOut, sale }: { soldOut: boolean; sale?: SaleInfo }
): HTMLElement {
  const onSale = soldOut ? undefined : sale;
  const kind = soldOut ? 'sold' : onSale ? 'sale' : 'plain';
  const template = page.querySelector<HTMLTemplateElement>(
    `template[data-rv-card="${kind}"]`
  )!;
  const cell = page.importNode(
    template.content.firstElementChild!,
    true
  ) as HTMLElement;
  const find = <T extends Element = HTMLElement>(selector: string) =>
    cell.querySelector<T>(selector)!;

  find('a').setAttribute('href', item.url);
  find('h3').textContent = item.title;
  find('.card-brand').textContent = item.brand ?? '';

  find('.card-price span').textContent = money(sale?.salePrice ?? item.price);
  if (onSale) {
    find('.card-price s').textContent = money(onSale.originalPrice);
    find('.card-badge').textContent = `${onSale.discountPercent}% Off`;
  }

  const button = find('.quick-view-trigger');
  button.setAttribute('data-product-id', item.id);
  button.setAttribute('data-variation-id', item.variationId);
  button.setAttribute(
    'aria-label',
    soldOut
      ? `Notify me when ${item.title} is back`
      : `Quick view ${item.title}`
  );

  const img = find<HTMLImageElement>('img');
  // The logo stands in whole, above the label; a photo fills the tile.
  if (!item.image) {
    img.classList.replace('object-cover', 'object-contain');
    img.classList.add('px-6', 'pt-6', 'pb-28');
  }
  img.setAttribute(
    'src',
    item.image
      ? toNetlifyImageCDN(item.image, 560, { height: 700 })
      : EL_CAMINO_LOGO_DATA_URI
  );
  img.setAttribute(
    'alt',
    `${item.brand ? `${item.brand} ` : ''}${item.title}, priced at ${money(item.price)}, ${soldOut ? 'currently out of stock' : 'in stock'}`
  );

  return cell;
}
