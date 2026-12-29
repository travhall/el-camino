// The cart page's line cards. A sold-out line has the same shape as any other,
// with its own actions where Remove and the quantity sit.
import type { CartItem } from './types';
import { linePath } from './lines';
import { MoneyUtils } from '@/lib/square/money';
import { toNetlifyImageCDN } from '@/lib/image/netlifyImageCDN';
import {
  EL_CAMINO_LOGO_DATA_URI,
  EL_CAMINO_LOADER_DATA_URI,
} from '@/lib/constants/assets';

/** Where a sold-out line's "Email me" has got to. */
export type NotifyState = 'ask' | 'done';

export const money = (amount: number) =>
  MoneyUtils.format(MoneyUtils.fromFloat(amount));

export const plural = (n: number, word: string) =>
  `${n} ${word}${n === 1 ? '' : 's'}`;

/** Escape HTML special characters to prevent XSS */
export function sanitize(str: string): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;');
}

const CELL = 'bg-(--surface-secondary)';
const FOCUS =
  'outline-0 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-(--ui-button-ring)';
const BUTTON = `rounded-sm cursor-pointer text-(--content-body) hover:bg-(--surface-tertiary) ${FOCUS}`;
const STEP = `size-11 flex items-center justify-center rounded-sm text-lg ${CELL} text-(--content-body) enabled:cursor-pointer enabled:hover:bg-(--surface-tertiary) disabled:cursor-not-allowed disabled:opacity-35 ${FOCUS}`;
const FLAG =
  'absolute top-0 left-0 z-10 border-r-2 border-b-2 border-(--surface-primary) px-1.5 py-0.5 text-[11px] font-bold leading-snug text-elco-beeswax-100';
const CARD =
  'grid grid-cols-[7rem_minmax(0,1fr)] lg:grid-cols-[10.5rem_minmax(0,1fr)] gap-0.5 min-h-28 lg:min-h-42';

/** The line total, with a unit price only when it says something the total
 *  does not: "pair" or "set of 2" as on the site, or each of several. */
export function renderPrice(item: CartItem): string {
  const sale = item.saleInfo;
  const price = sale?.salePrice || item.price;
  const unit = item.unit ? sanitize(item.unit) : '';
  const per = item.quantity > 1 ? `${money(price)} ${unit || 'each'}` : unit;

  return `
    <span data-line-subtotal class="font-display text-[1.625rem] lg:text-[1.75rem] font-extrabold leading-none ${sale ? 'text-(--content-emphasis)' : 'text-(--content-heading)'}">${money(price * item.quantity)}</span>
    ${sale ? `<span class="text-[13px] text-(--content-meta) line-through">${money(sale.originalPrice * item.quantity)}</span>` : ''}
    ${per ? `<span class="text-[13px] text-(--content-meta) max-lg:w-full">${per}</span>` : ''}`;
}

function photo(item: CartItem, key: string): string {
  const alt = sanitize(item.title);
  if (!item.image) {
    return `<img src="${EL_CAMINO_LOGO_DATA_URI}" alt="${alt}" class="absolute inset-0 h-full w-full object-contain p-4" />`;
  }
  return `
    <div class="loading-skeleton absolute inset-0 transition-opacity duration-300" id="cart-placeholder-${key}" aria-hidden="true">
      <div class="absolute inset-0 opacity-70" style="background-image: url('${EL_CAMINO_LOADER_DATA_URI}'); background-position: center; background-repeat: no-repeat;"></div>
    </div>
    <img
      src="${sanitize(toNetlifyImageCDN(item.image, 336, { height: 336 }))}"
      alt="${alt}"
      class="absolute inset-0 h-full w-full object-cover opacity-0 transition-opacity duration-300"
      loading="eager"
      data-shimmer-placeholder="cart-placeholder-${key}"
      data-shimmer-load-opacity="1"
    />`;
}

/** Brand, title and choice, with the change label in the card's corner. */
function words(item: CartItem, note: string): string {
  const url = sanitize(linePath(item));
  // A gift card's "choice" is its amount, which the price already says
  const choice =
    item.variationName &&
    !(item.isGiftCard && item.variationName.startsWith('$'))
      ? sanitize(item.variationName)
      : '';

  return `
    <div class="flex items-start justify-between gap-2">
      <p class="mb-1 min-w-0 text-xs uppercase tracking-wide text-(--content-meta)">${item.brand ? sanitize(item.brand) : ''}</p>
      ${note ? `<span data-note class="cart-tint -mt-3 -mr-3 mb-1.5 shrink-0 px-2 py-1.5 text-[11.5px] font-bold text-(--content-body) lg:-mt-3.5 lg:-mr-4 lg:px-3 lg:text-[12.5px]">${note}</span>` : ''}
    </div>
    <h3 class="line-clamp-2 font-sans text-[15.5px] lg:text-[17px] font-medium leading-snug text-(--content-heading)">
      <a href="${url}" data-astro-prefetch="viewport" class="transition-colors hover:text-(--content-emphasis)">${sanitize(item.title)}</a>
    </h3>
    ${choice ? `<p class="mt-0.5 text-sm text-(--content-meta)">${choice}</p>` : ''}`;
}

const INFO = `flex min-w-0 flex-1 flex-col px-3 py-3 lg:px-4 lg:pt-3.5 ${CELL}`;

export function renderCard(item: CartItem, max: number, note: string): string {
  const key = sanitize(`${item.id}:${item.variationId}`);
  const sale = item.saleInfo;
  const flag = sale
    ? `<span class="${FLAG} bg-elco-fig-leaf-600">${sale.discountPercent ?? Math.round((1 - sale.salePrice / sale.originalPrice) * 100)}% Off</span>`
    : '';
  const step = (action: string, label: string, off: boolean, sign: string) =>
    `<button type="button" class="${STEP}" data-action="${action}" data-item-key="${key}" aria-label="${label}" ${off ? 'disabled' : ''}><span aria-hidden="true">${sign}</span></button>`;

  return `
    <div class="${CARD}" data-item-container="${key}">
      <div class="relative overflow-hidden ${CELL}">${photo(item, key)}${flag}</div>
      <div class="flex min-w-0 flex-col gap-0.5">
        <div class="${INFO}">
          ${words(item, note)}
          <div data-price class="mt-auto flex flex-wrap items-baseline gap-x-2 pt-2.5">${renderPrice(item)}</div>
        </div>
        <div class="flex h-11 shrink-0 gap-0.5">
          <button type="button" class="flex-1 text-sm lg:w-40 lg:flex-none ${CELL} ${BUTTON}" data-action="remove" data-item-key="${key}" aria-label="Remove ${sanitize(item.title)}">Remove</button>
          <span class="hidden flex-1 lg:block ${CELL}"></span>
          ${step('decrease', 'Decrease quantity', item.quantity <= 1, '&minus;')}
          <span data-qty class="flex size-11 items-center justify-center ${CELL}">${item.quantity}</span>
          ${step('increase', 'Increase quantity', item.quantity >= max, '+')}
        </div>
      </div>
    </div>`;
}

export function renderSoldCard(
  item: CartItem,
  state: NotifyState | undefined,
  email: string
): string {
  const key = sanitize(`${item.id}:${item.variationId}`);
  const data = `data-item-key="${key}"`;
  const main = `font-bold bg-(--surface-tertiary) rounded-sm cursor-pointer text-(--content-body) disabled:opacity-40 ${FOCUS}`;
  const dismiss = `<button type="button" class="w-21 lg:w-24 text-sm ${CELL} ${BUTTON}" data-action="dismiss" ${data}>Dismiss</button>`;
  const actions =
    state === 'ask'
      ? `<input type="email" data-notify-email aria-label="Email" placeholder="Your email" autocomplete="email" value="${sanitize(email)}" class="min-w-0 flex-1 px-3 text-base text-(--content-body) ${CELL} ${FOCUS}" />
         <button type="button" class="${main} px-4 text-sm" data-action="send" ${data}>Notify me</button>`
      : state === 'done'
        ? `<p role="status" class="flex min-w-0 flex-1 items-center px-3 text-sm ${CELL}">We'll email you.</p>${dismiss}`
        : `<button type="button" class="${main} flex-1 text-sm" data-action="notify" ${data}>Email me when it's back</button>${dismiss}`;

  return `
    <div class="${CARD}" data-item-container="${key}" data-unavailable>
      <div class="relative overflow-hidden ${CELL}">
        <div class="absolute inset-0 grayscale opacity-55">${photo(item, key)}</div>
        <span class="${FLAG} bg-elco-sweet-tea-700">Out of Stock</span>
      </div>
      <div class="flex min-w-0 flex-col gap-0.5">
        <div class="${INFO}">${words(item, 'Not in order')}</div>
        <div class="flex h-11 shrink-0 gap-0.5">${actions}</div>
      </div>
    </div>`;
}

/** The second line of the items row on a small screen. */
export function itemsSummary(
  open: boolean,
  leftOut: number,
  changed: number
): string {
  if (open) return 'Hide items';
  const mark = (words: string) =>
    `<mark class="cart-tint px-1.5 py-0.5 font-bold text-(--content-body)">${words}</mark>`;
  const rest = changed
    ? plural(changed, leftOut ? 'other change' : 'change')
    : '';
  if (leftOut) {
    return `${mark(`${leftOut} out of stock, left out`)}${rest ? ` · ${rest}` : ''}`;
  }
  return rest ? `${mark(rest)} · View` : 'View or edit';
}
