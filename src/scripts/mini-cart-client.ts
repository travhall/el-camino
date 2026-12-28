import type { CartItem } from '@/lib/cart/types';
import { showNotification } from '@/lib/events';
import { createSlug, createVariantSlug } from '@/lib/square/slugUtils';
import {
  EL_CAMINO_LOGO_DATA_URI,
  EL_CAMINO_LOADER_DATA_URI,
} from '@/lib/constants/assets';
import { cart as cartInstance } from '@/lib/cart';
import { toNetlifyImageCDN } from '@/lib/image/netlifyImageCDN';

let inventoryData: Record<string, number> = {};
// Variations whose stock could not be checked. The endpoint counts them as 0,
// which must not read as sold out
let unknownStock = new Set<string>();

/** How many the shop has, or null when there is no limit to go by. */
function stockOf(item: CartItem): number | null {
  if (item.isGiftCard || unknownStock.has(item.variationId)) return null;
  return inventoryData[item.variationId] ?? null;
}

const maxQuantity = (item: CartItem) => Math.min(stockOf(item) ?? 99, 99);
const isSoldOut = (item: CartItem) => stockOf(item) === 0;
const keyOf = (item: CartItem) => `${item.id}:${item.variationId}`;

/** What can actually be bought: a sold-out line stays in the cart, uncounted. */
function buyableTotal(items: CartItem[]): number {
  return items
    .filter((item) => !isSoldOut(item))
    .reduce(
      (sum, item) =>
        sum + (item.saleInfo?.salePrice || item.price) * item.quantity,
      0
    );
}

// The line just removed, offered back from the place it was
let undoTimeout: ReturnType<typeof setTimeout> | null = null;
let pendingUndo: { item: CartItem; index: number; since: number } | null = null;
const UNDO_MS = 6000;

// Element to restore focus to on close. Module-level (not initMiniCart-local)
// because astro:page-load can re-fire and rebuild that closure while the
// cart is still open, which would otherwise silently drop this reference.
let miniCartTriggerElement: HTMLElement | null = null;

// Aborts the previous items-list click listener before adding a new one on
// each re-render. Previously this reset was done via cloneNode+replaceChild,
// but cloneNode copies onload/onerror as inert attribute strings without
// recompiling them into live handlers — product images would load
// successfully (network 200, naturalWidth set) yet never fire onload, so
// the loading placeholder never got removed.
let itemsListAbortController: AbortController | null = null;

function offerUndo(item: CartItem, index: number): void {
  if (undoTimeout) clearTimeout(undoTimeout);
  pendingUndo = { item, index, since: Date.now() };
  undoTimeout = setTimeout(dismissUndo, UNDO_MS);
}

function dismissUndo(): void {
  if (undoTimeout) clearTimeout(undoTimeout);
  undoTimeout = null;
  if (!pendingUndo) return;
  pendingUndo = null;

  // Take the row out where it stands: a redraw would reload every photo
  document.querySelector('#items-list [data-undo-row]')?.remove();
  const list = document.getElementById('items-list');
  if (list && !list.children.length) {
    document.getElementById('mini-cart-items')?.classList.add('hidden');
  }
}

async function handleUndoRemove(): Promise<void> {
  if (!pendingUndo) return;

  const itemToRestore = { ...pendingUndo.item };
  const { index } = pendingUndo;
  dismissUndo();

  try {
    const cartInstance = await loadCart();
    const key = `${itemToRestore.id}:${itemToRestore.variationId}`;
    const alreadyInCart = cartInstance
      .getItems()
      .some((i: CartItem) => `${i.id}:${i.variationId}` === key);

    let result: { success: boolean; message?: string };
    if (alreadyInCart) {
      // Item was re-added during the undo window — restore the snapshot quantity exactly
      result = await cartInstance.updateQuantity(key, itemToRestore.quantity);
    } else {
      result = await cartInstance.addItem(itemToRestore);
    }

    if (result.success) {
      cartInstance.moveItem(key, index);
      await updateMiniCartDisplay();
      showNotification(`"${itemToRestore.title}" restored`, 'success');
    } else {
      showNotification(result.message || 'Could not restore item', 'error');
    }
  } catch {
    showNotification('Could not restore item', 'error');
  }
}

/** Escape HTML special characters to prevent XSS in innerHTML templates */
function sanitize(str: string): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;');
}

async function loadCart() {
  return cartInstance;
}

// The photo fills a 136px cell, so twice that for retina screens. Non-remote
// sources (local paths, data URIs) pass through.
function optimizeCartImage(src: string): string {
  return toNetlifyImageCDN(src, 280, { height: 280 });
}

function formatPrice(price: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
  }).format(price);
}

const FREE_SHIPPING_THRESHOLD = 75; // $75.00

function updateShippingTracker(total: number): void {
  const tracker = document.getElementById('mini-cart-shipping-tracker');
  const earned = document.getElementById('mini-cart-shipping-earned');
  const remaining = document.getElementById('mini-cart-shipping-remaining');
  const progress = document.getElementById(
    'mini-cart-shipping-progress'
  ) as HTMLElement | null;

  if (!tracker || !earned) return;

  if (total >= FREE_SHIPPING_THRESHOLD) {
    tracker.classList.add('hidden');
    earned.classList.remove('hidden');
  } else {
    tracker.classList.remove('hidden');
    earned.classList.add('hidden');
    if (remaining)
      remaining.textContent = formatPrice(FREE_SHIPPING_THRESHOLD - total);
    if (progress) {
      progress.style.width = `${Math.min((total / FREE_SHIPPING_THRESHOLD) * 100, 100)}%`;
    }
  }
}

const CELL = 'bg-(--surface-secondary)';
const FOCUS =
  'outline-0 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-(--ui-button-ring)';
const STEP = `size-9 flex items-center justify-center rounded-sm bg-(--surface-tertiary) text-(--content-body) enabled:cursor-pointer disabled:cursor-not-allowed disabled:opacity-40 ${FOCUS}`;
const FLAG =
  'absolute top-0 left-0 z-10 border-r-2 border-b-2 border-(--surface-primary) px-1.5 py-0.5 text-[11px] font-bold leading-snug text-elco-beeswax-100';

function renderPhoto(item: CartItem, safeKey: string): string {
  const alt = sanitize(item.title);
  if (!item.image) {
    return `<img src="${EL_CAMINO_LOGO_DATA_URI}" alt="${alt}" class="absolute inset-0 h-full w-full object-contain p-6" />`;
  }
  return `
    <div class="loading-skeleton absolute inset-0 transition-opacity duration-300" id="mini-cart-placeholder-${safeKey}">
      <div class="absolute inset-0 opacity-70" style="background-image: url('${EL_CAMINO_LOADER_DATA_URI}'); background-size: 20px 18px; background-position: center; background-repeat: no-repeat;"></div>
    </div>
    <img
      src="${sanitize(optimizeCartImage(item.image))}"
      alt="${alt}"
      class="absolute inset-0 h-full w-full object-cover opacity-0 transition-opacity duration-300"
      loading="eager"
      data-cart-image
      data-item-key="${safeKey}"
    />`;
}

/** The line total, with a unit price only when it says something the total
 *  does not: "pair" or "set of 2" as on the site, or each of several. */
function renderPrice(item: CartItem): string {
  const sale = item.saleInfo;
  const price = sale?.salePrice || item.price;
  const unit = item.unit ? sanitize(item.unit) : '';
  const per =
    item.quantity > 1 ? `${formatPrice(price)} ${unit || 'each'}` : unit;

  return `
    <span class="font-display text-2xl font-extrabold leading-none ${sale ? 'text-(--content-emphasis)' : 'text-(--content-heading)'}">${formatPrice(price * item.quantity)}</span>
    ${sale ? `<span class="text-xs text-(--content-meta) line-through">${formatPrice(sale.originalPrice * item.quantity)}</span>` : ''}
    ${per ? `<span class="text-xs text-(--content-meta)">${per}</span>` : ''}`;
}

function renderCartItem(item: CartItem): string {
  // Sanitize all user-controlled strings before inserting into innerHTML
  const key = sanitize(keyOf(item));
  const title = sanitize(item.title);
  const gone = isSoldOut(item);

  // With the choice that is in the cart, not the product's first one
  const variant = item.variationName
    ? `?variant=${createVariantSlug(item.variationName)}`
    : '';
  const url = sanitize(`/product/${createSlug(item.title)}${variant}`);

  // A gift card's "choice" is its amount, which the price already says
  const choice =
    item.variationName &&
    !(item.isGiftCard && item.variationName.startsWith('$'))
      ? sanitize(item.variationName)
      : '';

  const sale = item.saleInfo;
  const flag = gone
    ? `<span class="${FLAG} bg-elco-sweet-tea-700">Out of Stock</span>`
    : sale
      ? `<span class="${FLAG} bg-elco-fig-leaf-600">${sale.discountPercent ?? Math.round((1 - sale.salePrice / sale.originalPrice) * 100)}% Off</span>`
      : '';

  // Unavailable is outlined, not filled, and drained of colour
  const dim = gone ? ' opacity-75' : '';
  const info = `
    <div class="flex min-w-0 flex-1 flex-col px-3 py-2.5 ${gone ? 'ring-2 ring-inset ring-(--surface-secondary)' : CELL}">
      ${item.brand ? `<p class="mb-0.5 text-[11px] leading-tight uppercase text-(--content-meta)${dim}">${sanitize(item.brand)}</p>` : ''}
      <h3 class="line-clamp-2 text-sm leading-tight ${gone ? 'text-(--content-meta)' : 'text-(--content-heading)'}${dim}">
        <a href="${url}" class="product-link transition-colors hover:text-(--content-emphasis)" data-product-url="${url}">${title}</a>
      </h3>
      ${choice ? `<p class="mt-px text-[12.5px] text-(--content-meta)${dim}">${choice}</p>` : ''}
      ${
        gone
          ? '<p class="mt-auto pt-1.5 text-[12.5px] text-(--content-meta)">Not included in subtotal</p>'
          : `<div data-price class="mt-auto flex flex-wrap items-baseline gap-x-1.5 pt-1.5">${renderPrice(item)}</div>`
      }
    </div>`;

  const remove = `<button type="button" class="flex-1 rounded-sm ${CELL} text-[13.5px] text-(--content-body) cursor-pointer hover:bg-(--surface-tertiary) ${FOCUS}" data-action="remove" data-item-key="${key}" aria-label="Remove ${title}">Remove</button>`;

  const stepper = gone
    ? ''
    : `<button type="button" class="${STEP}" data-action="decrease" data-item-key="${key}" aria-label="Decrease quantity" ${item.quantity <= 1 ? 'disabled' : ''}><span aria-hidden="true">&minus;</span></button>
      <span data-qty class="flex size-9 items-center justify-center ${CELL}">${item.quantity}</span>
      <button type="button" class="${STEP}" data-action="increase" data-item-key="${key}" aria-label="Increase quantity" ${item.quantity >= maxQuantity(item) ? 'disabled' : ''}><span aria-hidden="true">+</span></button>`;

  return `
    <div class="grid min-h-[8.875rem] grid-cols-[8.5rem_minmax(0,1fr)] gap-0.5" data-cart-row data-item-key="${key}" ${gone ? 'data-unavailable' : ''}>
      <div class="relative overflow-hidden ${gone ? '' : CELL}">
        <div class="absolute inset-0 ${gone ? 'opacity-35 grayscale' : ''}">${renderPhoto(item, key)}</div>
        ${flag}
      </div>
      <div class="flex min-w-0 flex-col gap-0.5">
        ${info}
        <div class="flex h-9 shrink-0 gap-0.5">${remove}${stepper}</div>
      </div>
    </div>`;
}

/** The strip under the undo row runs down the time left. A redraw makes a new
 *  one, so it is set to where the old one had got to. */
function runUndoTimer(list: HTMLElement): void {
  if (!pendingUndo) return;
  const strip = list.querySelector<HTMLElement>('[data-undo-timer]');
  const run = strip?.animate?.([{ width: '100%' }, { width: '0%' }], {
    duration: UNDO_MS,
    fill: 'forwards',
  });
  if (run) run.currentTime = Date.now() - pendingUndo.since;
}

function renderUndoRow(item: CartItem): string {
  return `
    <div data-undo-row role="status" class="relative flex h-11 gap-0.5">
      <span data-undo-timer aria-hidden="true" class="pointer-events-none absolute bottom-0 left-0 z-10 h-1 w-full bg-(--content-emphasis)"></span>
      <span class="flex min-w-0 flex-1 items-center px-3 text-sm text-(--content-meta) ${CELL}"><span class="truncate">Removed ${sanitize(item.title)}</span></span>
      <button type="button" class="w-21 rounded-sm ${CELL} font-bold text-(--content-body) cursor-pointer hover:bg-(--surface-tertiary) ${FOCUS}" data-action="undo">Undo</button>
    </div>`;
}

// CSP's script-src has no 'unsafe-inline', which silently blocks inline
// onload/onerror HTML attributes (they never fire — no CSP report either,
// browsers just skip compiling them). Handlers must be attached via
// addEventListener from this external script instead.
function attachCartImageHandlers(container: HTMLElement): void {
  container
    .querySelectorAll<HTMLImageElement>('img[data-cart-image]')
    .forEach((img) => {
      const key = img.dataset.itemKey;
      const removePlaceholder = () => {
        if (key) {
          document.getElementById(`mini-cart-placeholder-${key}`)?.remove();
        }
      };

      if (img.complete && img.naturalWidth > 0) {
        img.style.opacity = '1';
        removePlaceholder();
        return;
      }

      img.addEventListener(
        'load',
        () => {
          img.style.opacity = '1';
          removePlaceholder();
        },
        { once: true }
      );
      img.addEventListener(
        'error',
        () => {
          img.src = EL_CAMINO_LOGO_DATA_URI;
          img.style.opacity = '1';
          removePlaceholder();
        },
        { once: true }
      );
    });
}

async function loadInventoryData(items: CartItem[]): Promise<void> {
  if (items.length === 0) return;

  try {
    const variationIds = items.map((item) => item.variationId);
    const response = await fetch('/api/cart-inventory', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ variationIds }),
    });

    if (response.ok) {
      const data = await response.json();
      inventoryData = data.inventory || {};
      unknownStock = new Set(data.unknown ?? []);
    }
  } catch (error) {
    console.warn('Failed to load inventory data:', error);
  }
}

async function updateMiniCartItemQuantity(itemKey: string): Promise<void> {
  const cartInstance = await loadCart();
  const items = cartInstance.getItems();
  const item = items.find(
    (i: CartItem) => `${i.id}:${i.variationId}` === itemKey
  );

  if (!item) {
    // Item was removed, do full update
    await updateMiniCartDisplay();
    return;
  }

  const total = buyableTotal(items);
  const count = cartInstance.getItemCount();

  // Update cart count
  const countEl = document.getElementById('mini-cart-count');
  if (countEl) {
    countEl.textContent = count.toString();
  }

  const row = document.querySelector<HTMLElement>(
    `[data-cart-row][data-item-key="${itemKey}"]`
  );
  if (row) {
    const qty = row.querySelector('[data-qty]');
    if (qty) qty.textContent = item.quantity.toString();

    const price = row.querySelector('[data-price]');
    if (price) price.innerHTML = renderPrice(item);

    const decrease = row.querySelector<HTMLButtonElement>(
      '[data-action="decrease"]'
    );
    if (decrease) decrease.disabled = item.quantity <= 1;

    const increase = row.querySelector<HTMLButtonElement>(
      '[data-action="increase"]'
    );
    if (increase) increase.disabled = item.quantity >= maxQuantity(item);
  }

  // Update cart total
  const totalEl = document.getElementById('mini-cart-total');
  if (totalEl) {
    totalEl.textContent = formatPrice(total);
  }
  updateShippingTracker(total);
}

/** Bring down any quantity the shop can no longer fill, and say so. Only while
 *  the drawer is open: it also redraws unseen, where a toast would puzzle. */
async function fitToStock(items: CartItem[]): Promise<void> {
  const overlay = document.getElementById('mini-cart-overlay');
  if (!overlay || overlay.classList.contains('hidden')) return;

  for (const item of items) {
    const stock = stockOf(item);
    if (stock === null || stock === 0 || item.quantity <= stock) continue;
    await cartInstance.updateQuantity(keyOf(item), stock);
    showNotification(
      `Only ${stock} of ${item.title} left, so we updated your cart.`,
      'warning',
      6000
    );
  }
}

/** A redraw replaces every button, so note which one had the keyboard and
 *  give it back. */
function focusedControl(list: HTMLElement): (() => void) | null {
  const held = document.activeElement as HTMLElement | null;
  const action = held?.dataset.action;
  if (!action || !list.contains(held)) return null;

  const key = held.dataset.itemKey;
  return () =>
    Array.from(list.querySelectorAll<HTMLElement>(`[data-action="${action}"]`))
      .find((el) => el.dataset.itemKey === key)
      ?.focus();
}

async function updateMiniCartDisplay(): Promise<void> {
  const loadingEl = document.getElementById('mini-cart-loading');
  const emptyEl = document.getElementById('mini-cart-empty');
  const itemsEl = document.getElementById('mini-cart-items');
  const footerEl = document.getElementById('mini-cart-footer');
  const countEl = document.getElementById('mini-cart-count');
  const totalEl = document.getElementById('mini-cart-total');
  const itemsListEl = document.getElementById('items-list');

  if (
    !loadingEl ||
    !emptyEl ||
    !itemsEl ||
    !footerEl ||
    !countEl ||
    !totalEl ||
    !itemsListEl
  ) {
    console.error('Mini cart elements not found');
    return;
  }

  try {
    const cartInstance = await loadCart();
    await loadInventoryData(cartInstance.getItems());
    await fitToStock(cartInstance.getItems());

    // Read after the waits: either may have changed what is in the cart
    const items = cartInstance.getItems();
    const total = buyableTotal(items);
    const count = cartInstance.getItemCount();

    countEl.textContent = count.toString();
    loadingEl.classList.add('hidden');

    const rows = items.map(renderCartItem);
    if (pendingUndo) {
      rows.splice(pendingUndo.index, 0, renderUndoRow(pendingUndo.item));
    }

    // Under the undo row too: the cart is empty as soon as the last item goes
    emptyEl.classList.toggle('hidden', items.length > 0);
    itemsEl.classList.toggle('hidden', rows.length === 0);
    footerEl.classList.toggle('hidden', items.length === 0);

    const focused = focusedControl(itemsListEl);
    itemsListEl.innerHTML = rows.join('');
    focused?.();
    runUndoTimer(itemsListEl);
    totalEl.textContent = formatPrice(total);
    updateShippingTracker(total);

    const checkout = document.getElementById(
      'mini-cart-checkout'
    ) as HTMLButtonElement | null;
    if (checkout) checkout.disabled = items.every(isSoldOut);

    attachCartImageHandlers(itemsListEl);
    setupQuantityControls();
  } catch (error) {
    console.error('Error updating mini cart display:', error);
    loadingEl.classList.add('hidden');
    itemsEl.classList.add('hidden');
    emptyEl.classList.remove('hidden');
  }
}

/** Remove a line, leaving Undo in its place. */
async function removeLine(itemKey: string): Promise<void> {
  const items = cartInstance.getItems();
  const index = items.findIndex((i: CartItem) => keyOf(i) === itemKey);
  if (index < 0) return;

  // Set first: removing announces a change, which redraws the list. A sold-out
  // line could not be added back, so it gets no Undo
  if (isSoldOut(items[index])) dismissUndo();
  else offerUndo(items[index], index);
  cartInstance.removeItem(itemKey);
  await updateMiniCartDisplay();
  // The button that was pressed is gone, so keep the keyboard here
  document
    .querySelector<HTMLElement>('#items-list [data-action="undo"]')
    ?.focus();
}

function setupQuantityControls(): void {
  const itemsListEl = document.getElementById('items-list');
  if (!itemsListEl) return;

  // Remove the previous render's listener before attaching a new one
  if (itemsListAbortController) {
    itemsListAbortController.abort();
  }
  itemsListAbortController = new AbortController();
  const { signal } = itemsListAbortController;

  // Add event listener for both quantity controls AND product links
  itemsListEl.addEventListener(
    'click',
    async (e) => {
      // Handle product links
      const productLink = (e.target as HTMLElement).closest(
        'a.product-link'
      ) as HTMLAnchorElement;
      if (productLink) {
        // Don't prevent default - let link work naturally
        // Just close the mini cart and let Astro handle navigation
        closeMiniCart();
        return;
      }

      // Handle quantity control buttons (existing logic)
      const button = (e.target as HTMLElement).closest(
        'button[data-action]'
      ) as HTMLButtonElement;
      if (!button || button.disabled) return;

      e.preventDefault();

      const action = button.dataset.action;
      const itemKey = button.dataset.itemKey;

      if (action === 'undo') {
        await handleUndoRemove();
        return;
      }
      if (!itemKey) return;

      try {
        const cartInstance = await loadCart();

        switch (action) {
          case 'increase':
            const items = cartInstance.getItems();
            const item = items.find(
              (i: CartItem) => `${i.id}:${i.variationId}` === itemKey
            );
            if (item) {
              const newQty = item.quantity + 1;
              const stock = stockOf(item);

              if (stock === null || newQty <= stock) {
                await cartInstance.updateQuantity(itemKey, newQty);
                await updateMiniCartItemQuantity(itemKey);
              } else {
                showNotification(
                  stock === 0 ? 'Out of stock' : `Only ${stock} available`,
                  'error'
                );
              }
            }
            break;

          case 'decrease': {
            const currentItems = cartInstance.getItems();
            const currentItem = currentItems.find(
              (i: CartItem) => `${i.id}:${i.variationId}` === itemKey
            );
            if (currentItem) {
              if (currentItem.quantity === 1) {
                await removeLine(itemKey);
              } else {
                await cartInstance.updateQuantity(
                  itemKey,
                  currentItem.quantity - 1
                );
                await updateMiniCartItemQuantity(itemKey);
              }
            }
            break;
          }

          case 'remove':
            await removeLine(itemKey);
            break;
        }
      } catch (error) {
        console.error('Error handling quantity action:', error);
        showNotification('Error updating cart', 'error');
      }
    },
    { signal }
  );

  // Make closeMiniCart function accessible to this scope
  function closeMiniCart() {
    const overlay = document.getElementById('mini-cart-overlay');
    const panel = document.getElementById('mini-cart-panel');

    if (overlay && panel) {
      panel.setAttribute('inert', '');
      overlay.classList.add('opacity-0');
      panel.classList.add('translate-x-full');
      document.body.style.overflow = 'unset';
      dismissUndo();

      setTimeout(() => {
        overlay.classList.add('hidden');
        panel.removeAttribute('inert');
      }, 300);
    }
  }
}

function initMiniCart(signal: AbortSignal) {
  const overlay = document.getElementById('mini-cart-overlay');
  const panel = document.getElementById('mini-cart-panel');
  const closeButton = document.getElementById('close-mini-cart');
  const continueShoppingButton = document.getElementById('continue-shopping');
  const checkoutButton = document.getElementById('mini-cart-checkout');

  // Early return if essential elements missing
  if (!overlay || !panel || !closeButton) {
    console.error('Mini cart elements not found');
    return;
  }

  function openMiniCart() {
    if (overlay && panel && closeButton) {
      miniCartTriggerElement = document.activeElement as HTMLElement | null;
      overlay.classList.remove('hidden');
      panel.removeAttribute('inert');

      // Prevent page scrolling when MiniCart is open
      document.body.style.overflow = 'hidden';

      requestAnimationFrame(() => {
        overlay.classList.remove('opacity-0');
        panel.classList.remove('translate-x-full');
      });

      closeButton.focus();
      updateMiniCartDisplay();
    }
  }

  function closeMiniCart() {
    if (overlay && panel) {
      panel.setAttribute('inert', '');
      overlay.classList.add('opacity-0');
      panel.classList.add('translate-x-full');

      // Restore page scrolling when MiniCart is closed
      document.body.style.overflow = 'unset';
      dismissUndo();

      // Restoring focus in the same tick as setting `inert` can be overridden
      // by the browser's own async blur-to-body handling for the now-inert
      // subtree, so defer it until after that settles.
      setTimeout(() => {
        overlay.classList.add('hidden');
        panel.removeAttribute('inert');
        miniCartTriggerElement?.focus();
        miniCartTriggerElement = null;
      }, 300);
    }
  }

  closeButton.addEventListener('click', closeMiniCart);
  overlay.addEventListener('click', closeMiniCart);

  // The empty cart's "Continue Shopping" closes the drawer
  if (continueShoppingButton) {
    continueShoppingButton.addEventListener('click', closeMiniCart);
  }

  // Checkout button navigates to cart page
  if (checkoutButton) {
    checkoutButton.addEventListener('click', async () => {
      const cartInstance = await loadCart();
      const items = cartInstance.getItems();

      if (items.length === 0) {
        showNotification('Your cart is empty', 'error');
        return;
      }

      // Navigate to cart page (which is now the checkout page)
      window.location.href = '/cart';
    });
  }

  window.addEventListener('openMiniCart', openMiniCart, { signal });
  window.addEventListener('cartUpdated', updateMiniCartDisplay, { signal });

  document.addEventListener(
    'keydown',
    (e) => {
      if (!panel || panel.classList.contains('translate-x-full')) return;

      if (e.key === 'Escape') {
        closeMiniCart();
        return;
      }

      if (e.key !== 'Tab') return;

      const focusable = Array.from(
        panel.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      ).filter((el) => el.offsetParent !== null);
      if (focusable.length === 0) return;

      const first = focusable[0];
      const last = focusable[focusable.length - 1];

      if (e.shiftKey) {
        if (document.activeElement === first) {
          e.preventDefault();
          last.focus();
        }
      } else if (document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    },
    { signal }
  );
}

// AbortController ensures all window/document listeners from the previous
// initMiniCart call are torn down before re-registering on each navigation.
// Without this, every astro:page-load stacks a new openMiniCart listener on
// window, causing stale no-op handlers to absorb clicks before the live one fires.
let miniCartAbortController: AbortController | null = null;

function initMiniCartWithCleanup() {
  if (miniCartAbortController) {
    miniCartAbortController.abort();
  }
  miniCartAbortController = new AbortController();
  initMiniCart(miniCartAbortController.signal);
}

// astro:page-load fires on first load (ClientRouter active) and every navigation.
// No need for a separate DOMContentLoaded/immediate-init path.
document.addEventListener('astro:page-load', initMiniCartWithCleanup);
