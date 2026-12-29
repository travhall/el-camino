// src/scripts/cart-page-client.ts
// Cart page logic, moved unchanged from the hoisted <script> in
// src/pages/cart.astro (plan 229). Only the registration at the bottom is wrapped
// in a guarded init() so tests can control when it runs.
import { cart } from '@/lib/cart';
import type { CartItem } from '@/lib/cart/types';
import { buyableTotal, linePath } from '@/lib/cart/lines';
import {
  itemsSummary,
  money,
  plural,
  renderCard,
  renderPrice,
  renderSoldCard,
  sanitize,
  type NotifyState,
} from '@/lib/cart/pageCards';
import {
  checkFields,
  fieldHint,
  type FulfillmentMethod,
} from '@/lib/cart/checkoutForm';
import {
  UNDO_MS,
  undoRowHtml,
  runUndoTimer,
  type Removed,
} from '@/lib/cart/undoRow';
import {
  FREE_SHIPPING_THRESHOLD_DOLLARS as FREE_FROM,
  FLAT_RATE_SHIPPING_DOLLARS as FLAT_RATE,
} from '@/lib/config/shipping';
import { showNotification } from '@/lib/events';

interface CartWindow {
  showModal?: (
    title: string,
    message: string,
    onConfirm: () => void,
    confirmText?: string,
    cancelText?: string
  ) => void;
}

interface CheckoutRequestBody {
  items: CartItem[];
  fulfillmentMethod: FulfillmentMethod;
  shippingAddress?: {
    name: string;
    email: string;
    phone: string;
    street1: string;
    street2?: string;
    city: string;
    state: string;
    zip: string;
    instructions?: string;
  };
  pickupContact?: {
    name: string;
    email: string;
    phone: string;
    notes?: string;
  };
  checkoutKey?: string;
}

let isUpdating = false;
let inventoryData: Record<string, number> = {};
// Variations whose stock could not be checked. The endpoint counts them as 0,
// which must not read as sold out
let unknownStock = new Set<string>();
let summaryUpdateTimeout: number;
let summaryRequest = 0;
let nothingBuyable = false;
// The prices on screen, or null before the first render. A sale can start or
// end after the rows are drawn
let renderedPrices: string | null = null;
let redrawWanted = false;
/** Quantities the page brought down to the stock, to label their cards. */
let lowered = new Map<string, { from: number; to: number }>();
let notify = new Map<string, NotifyState>();
let removed: (Removed<CartItem> & { row: number }) | null = null;
let undoTimeout: number | undefined;
/** The item list on a small screen; a large one always shows it. */
let listOpen = false;
/** Whether Continue has been pressed, so the fields now report themselves. */
let tried = false;

const NOTHING_BUYABLE = 'Nothing in your cart can be bought right now.';
const MAX_GIFT_CARDS = 10;

const keyOf = (item: CartItem) => `${item.id}:${item.variationId}`;
const findLine = (key: string) =>
  cart.getItems().find((item: CartItem) => keyOf(item) === key);

/** How many the shop has, or null when there is no limit to go by. */
function stockOf(item: CartItem): number | null {
  if (item.isGiftCard || unknownStock.has(item.variationId)) return null;
  return inventoryData[item.variationId] ?? null;
}

function isSoldOut(item: CartItem): boolean {
  const stock = stockOf(item);
  return stock !== null && stock <= 0;
}

function maxQuantity(item: CartItem): number {
  if (item.isGiftCard) return MAX_GIFT_CARDS;
  return stockOf(item) ?? 99;
}

const buyableItems = () =>
  cart.getItems().filter((item: CartItem) => !isSoldOut(item));
const subtotalNow = () => buyableTotal(cart.getItems(), isSoldOut);

const priceSignature = (items: CartItem[]) =>
  items
    .map(
      (item) =>
        `${keyOf(item)}:${item.price}:${item.saleInfo?.salePrice}:${item.saleInfo?.originalPrice}`
    )
    .join('|');

function getCartWindow(): CartWindow | null {
  if (typeof window === 'undefined') return null;
  return window as CartWindow;
}

function setLoading(show: boolean): void {
  const overlay = document.getElementById('loading-overlay');
  if (overlay) {
    overlay.classList.toggle('hidden', !show);
    overlay.classList.toggle('flex', show);
  }
}

const byId = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T | null;
const setText = (id: string, value: string) => {
  const el = byId(id);
  if (el) el.textContent = value;
};

const chosenMethod = () =>
  document.querySelector<HTMLInputElement>('input[name="fulfillment"]:checked')
    ?.value as FulfillmentMethod | undefined;

/** Why the page will not go on, once it has been asked to. */
function applyCheckoutState(): void {
  const button = byId<HTMLButtonElement>('checkout-button');
  if (button) button.disabled = nothingBuyable || cart.getItems().length === 0;

  const hint = byId('checkout-hint');
  if (!hint) return;
  hint.dataset.usualText ??= hint.textContent ?? '';
  const method = chosenMethod();
  const first = tried && method ? checkFields(method)[0] : undefined;
  hint.textContent = nothingBuyable
    ? NOTHING_BUYABLE
    : first
      ? fieldHint(first)
      : hint.dataset.usualText;
  hint.toggleAttribute('data-missing', nothingBuyable || !!first);
}

function showConfirmModal(
  title: string,
  message: string,
  onConfirm: () => void
): void {
  const cartWindow = getCartWindow();
  if (cartWindow?.showModal) {
    cartWindow.showModal(title, message, onConfirm, 'Remove', 'Cancel');
    return;
  }
  if (confirm(`${title}\n\n${message}`)) onConfirm();
}

async function restoreCartItem(
  item: CartItem
): Promise<{ success: boolean; message?: string }> {
  const key = `${item.id}:${item.variationId}`;
  const alreadyInCart = cart
    .getItems()
    .some((i: CartItem) => `${i.id}:${i.variationId}` === key);
  if (alreadyInCart) {
    cart.updateQuantity(key, item.quantity);
    return { success: true };
  }
  return await cart.addItem(item);
}

async function loadInventoryData(items: CartItem[]): Promise<void> {
  unknownStock = new Set();
  if (items.length === 0) {
    inventoryData = {};
    return;
  }
  try {
    const variationIds = items
      .filter((item: CartItem) => !item.isGiftCard)
      .map((item: CartItem) => item.variationId);
    const response = await fetch('/api/cart-inventory', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ variationIds }),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const result = await response.json();
    if (result.success && result.inventory) {
      inventoryData = result.inventory;
      unknownStock = new Set(result.unknown ?? []);
    } else {
      throw new Error(result.error || 'Failed to load inventory');
    }
  } catch (error) {
    console.error('Error loading inventory data:', error);
    inventoryData = {};
    items.forEach((item) => {
      inventoryData[item.variationId] = 99;
    });
  }
}

const noteFor = (item: CartItem) => {
  const change = lowered.get(keyOf(item));
  if (change) return `Qty ${change.from} to ${change.to}`;
  return item.priceDropped ? 'Price drop' : '';
};

const typedEmail = () =>
  byId<HTMLInputElement>('shipping-email')?.value ||
  byId<HTMLInputElement>('pickup-email')?.value ||
  '';

const soldCard = (item: CartItem) =>
  renderSoldCard(item, notify.get(keyOf(item)), typedEmail());

const cardOf = (key: string) =>
  document.querySelector<HTMLElement>(`[data-item-container="${key}"]`);

/** The items row, the summary and the delivery costs that follow the cart. */
function paintTotals(): void {
  const items = cart.getItems();
  const buyable = buyableItems();
  const subtotal = subtotalNow();
  const count = buyable.reduce((sum, item) => sum + item.quantity, 0);
  const method = chosenMethod();

  setText('cart-title-count', plural(count, 'item'));
  setText('items-count', plural(count, 'item'));
  setText('items-sum', money(subtotal));
  const summary = byId('items-summary');
  if (summary) {
    summary.innerHTML = itemsSummary(
      listOpen,
      items.length - buyable.length,
      buyable.filter(noteFor).length
    );
  }

  setText('subtotal-label', `Subtotal (${plural(count, 'item')})`);
  setText('subtotal', money(subtotal));
  setText('shipping-label', method === 'pickup' ? 'Store pick up' : 'Shipping');

  const free = subtotal >= FREE_FROM;
  const tabCost = document.querySelector('[data-shipping-cost-label]');
  if (tabCost) tabCost.textContent = free ? 'Free' : money(FLAT_RATE);
  byId('free-shipping')?.classList.toggle(
    'hidden',
    method !== 'shipping' || subtotal <= 0
  );
  setText(
    'free-shipping-text',
    free
      ? '✓ You have free shipping'
      : `Add ${money(FREE_FROM - subtotal)} for free shipping`
  );
  const bar = byId('free-shipping-progress');
  if (bar) bar.style.width = `${Math.min((subtotal / FREE_FROM) * 100, 100)}%`;
}

// ── Checkout ──────────────────────────────────────────────────────────────

async function handleCheckout(): Promise<void> {
  try {
    if (cart.getItems().length === 0) {
      showNotification('Your cart is empty', 'error');
      return;
    }
    // What the totals on screen are for, and nothing else
    const items = buyableItems();
    if (items.length === 0) {
      showNotification(NOTHING_BUYABLE, 'error');
      return;
    }

    const fulfillmentMethod = chosenMethod();
    if (!fulfillmentMethod) {
      showNotification('Please choose a fulfillment method', 'error');
      return;
    }

    const formName =
      fulfillmentMethod === 'shipping'
        ? '[data-shipping-form]'
        : '[data-pickup-form]';
    const form = document.querySelector<HTMLElement>(formName);
    if (!form) {
      showNotification(
        `${fulfillmentMethod === 'shipping' ? 'Shipping' : 'Pick up'} form not found`,
        'error'
      );
      return;
    }

    tried = true;
    const missing = checkFields(fulfillmentMethod);
    applyCheckoutState();
    if (missing.length) {
      missing[0].focus?.({ preventScroll: true });
      missing[0].scrollIntoView?.({ block: 'center' });
      return;
    }

    const requestBody: CheckoutRequestBody = { items, fulfillmentMethod };

    if (fulfillmentMethod === 'shipping') {
      requestBody.shippingAddress = {
        name: `${(form.querySelector('#shipping-first-name') as HTMLInputElement).value} ${(form.querySelector('#shipping-last-name') as HTMLInputElement).value}`.trim(),
        email: (form.querySelector('#shipping-email') as HTMLInputElement)
          .value,
        phone: (form.querySelector('#shipping-phone') as HTMLInputElement)
          .value,
        street1: (form.querySelector('#shipping-address') as HTMLInputElement)
          .value,
        street2:
          (form.querySelector('#shipping-address2') as HTMLInputElement)
            .value || undefined,
        city: (form.querySelector('#shipping-city') as HTMLInputElement).value,
        state: (form.querySelector('#shipping-state') as HTMLSelectElement)
          .value,
        zip: (form.querySelector('#shipping-zip') as HTMLInputElement).value,
        instructions:
          (form.querySelector('#shipping-instructions') as HTMLTextAreaElement)
            .value || undefined,
      };
    } else {
      requestBody.pickupContact = {
        name: (form.querySelector('#pickup-name') as HTMLInputElement).value,
        email: (form.querySelector('#pickup-email') as HTMLInputElement).value,
        phone: (form.querySelector('#pickup-phone') as HTMLInputElement).value,
        notes:
          (form.querySelector('#pickup-notes') as HTMLTextAreaElement)?.value ||
          undefined,
      };
    }

    setLoading(true);
    requestBody.checkoutKey = crypto.randomUUID();

    const response = await fetch('/api/create-checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(requestBody),
    });

    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Checkout failed');
    if (!data.checkoutUrl) throw new Error('No checkout URL returned');

    if (data.cartUpdated) {
      cart.reconcileWithServerCart(data.adjustedCart || []);
    }

    if (data.stockMessage) {
      showNotification(data.stockMessage, 'error');
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }

    if (data.orderId) {
      sessionStorage.setItem('square-pending-orderId', data.orderId);
    }

    showNotification('Redirecting to checkout...', 'success');
    window.location.href = data.checkoutUrl;
  } catch (error) {
    showNotification(
      error instanceof Error
        ? error.message
        : 'Checkout failed. Please try again.',
      'error'
    );
  } finally {
    setLoading(false);
  }
}

function handleClearCart(): void {
  const itemCount = cart.getItemCount();
  if (itemCount === 0) {
    showNotification('Cart is already empty', 'error');
    return;
  }

  const items = cart.getItems();
  const snapshot = items.map((item: CartItem) => ({ ...item }));
  const isSingle = items.length === 1;

  showConfirmModal(
    isSingle ? 'Remove Item' : 'Clear Cart',
    isSingle
      ? `Are you sure you want to remove "${items[0].title}" from your cart?`
      : `Are you sure you want to remove all ${itemCount} item${itemCount > 1 ? 's' : ''} from your cart?`,
    async () => {
      forgetRemoved();
      cart.clear();
      tried = false;
      await updateDisplay();
      showNotification(
        isSingle ? `"${snapshot[0].title}" removed` : 'Cart cleared',
        'success',
        10000,
        {
          label: 'Undo',
          onClick: async () => {
            try {
              for (const item of snapshot) await restoreCartItem(item);
              await updateDisplay();
              showNotification(
                snapshot.length === 1
                  ? `"${snapshot[0].title}" restored`
                  : `${snapshot.length} items restored`,
                'success'
              );
            } catch {
              showNotification('Could not restore cart items', 'error');
            }
          },
        }
      );
    }
  );
}

/** Rounded down: a fraction of a pixel under the header shows what is behind. */
const headerHeight = () =>
  Math.floor(
    document.querySelector('header')?.getBoundingClientRect().height ?? 0
  );

function setListOpen(open: boolean): void {
  listOpen = open;
  byId('items-panel')?.classList.toggle('max-lg:hidden', !open);
  const toggle = byId('items-toggle');
  if (!toggle) return;
  toggle.setAttribute('aria-expanded', String(open));
  // Open, the row stays at the top, so the list can be closed from anywhere in it
  toggle.classList.toggle('max-lg:sticky', open);
  paintTotals();
  const header = headerHeight();
  if (!open && toggle.getBoundingClientRect().top < header) {
    toggle.scrollIntoView?.();
  }
}

/** Property handlers, so a repeated page-load cannot double them. */
function attachEventListeners(): void {
  const header = headerHeight();
  for (const id of ['items-toggle', 'delivery-heading']) {
    const el = byId(id);
    if (el) el.style.scrollMarginTop = `${header}px`;
  }
  const toggle = byId('items-toggle');
  if (toggle) {
    toggle.style.top = `${header}px`;
    toggle.onclick = () => setListOpen(!listOpen);
  }
  const done = byId('items-done');
  if (done) {
    done.onclick = () => {
      setListOpen(false);
      byId('delivery-heading')?.scrollIntoView?.();
    };
  }

  const checkout = byId('checkout-button');
  if (checkout) checkout.onclick = () => void handleCheckout();
  const clear = byId('clear-cart-button');
  if (clear) clear.onclick = handleClearCart;

  const form = byId('fulfillment-selector-wrapper');
  if (form) {
    const recheck = () => {
      if (tried) applyCheckoutState();
    };
    form.oninput = recheck;
    form.onchange = recheck;
  }

  const list = byId('cart-items-list');
  if (list) list.onclick = handleListClick;
}

async function handleListClick(e: Event): Promise<void> {
  const button = (e.target as HTMLElement).closest<HTMLButtonElement>(
    'button[data-action]'
  );
  if (!button || button.disabled) return;
  e.preventDefault();

  const { action, itemKey = '' } = button.dataset;
  try {
    if (action === 'undo') return await undoRemove();
    const line = findLine(itemKey);
    if (!line) return;

    switch (action) {
      case 'increase': {
        const max = maxQuantity(line);
        if (line.quantity + 1 > max) {
          showNotification(`Only ${max} available`, 'error');
          return;
        }
        await cart.updateQuantity(itemKey, line.quantity + 1);
        return await updateCartItemQuantity(itemKey);
      }
      case 'decrease':
        if (line.quantity === 1) return await removeLine(itemKey);
        await cart.updateQuantity(itemKey, line.quantity - 1);
        return await updateCartItemQuantity(itemKey);
      case 'remove':
      case 'dismiss':
        return await removeLine(itemKey);
      case 'notify': {
        notify.set(itemKey, 'ask');
        const card = cardOf(itemKey);
        if (card) card.outerHTML = soldCard(line);
        cardOf(itemKey)
          ?.querySelector<HTMLInputElement>('[data-notify-email]')
          ?.focus();
        return;
      }
      case 'send':
        return await signUp(line, button);
    }
  } catch (error) {
    console.error('Error handling cart action:', error);
    showNotification('Error updating cart', 'error');
  }
}

/** Ask to be told when a sold-out line is back. */
async function signUp(
  line: CartItem,
  button: HTMLButtonElement
): Promise<void> {
  const key = keyOf(line);
  const input = cardOf(key)?.querySelector<HTMLInputElement>(
    '[data-notify-email]'
  );
  const email = input?.value.trim() ?? '';
  if (!email || !input?.validity.valid) {
    showNotification('Enter a valid email address', 'error');
    input?.focus();
    return;
  }

  const body = new FormData();
  body.set('email', email);
  body.set('product_title', line.title);
  body.set('product_id', line.id);
  body.set('variation_id', line.variationId);
  body.set('product_url', new URL(linePath(line), window.location.href).href);
  const failed = 'Could not sign you up. Please try again.';

  button.disabled = true;
  try {
    const response = await fetch('/api/back-in-stock', {
      method: 'POST',
      body,
    });
    if (!response.ok) {
      const data = await response.json().catch(() => null);
      showNotification(data?.error || failed, 'error');
      return;
    }
    notify.set(key, 'done');
    const card = cardOf(key);
    if (card) card.outerHTML = soldCard(line);
  } catch {
    showNotification(failed, 'error');
  } finally {
    button.disabled = false;
  }
}

function forgetRemoved(): void {
  clearTimeout(undoTimeout);
  removed = null;
}

/** The time to take it back is up. */
function dismissUndo(): void {
  forgetRemoved();
  // Take the row out where it stands: a redraw would reload every photo
  document.querySelector('#cart-items-list [data-undo-row]')?.remove();
  if (cart.getItems().length === 0) updateDisplay();
}

async function removeLine(itemKey: string): Promise<void> {
  const items = cart.getItems();
  const index = items.findIndex((item) => keyOf(item) === itemKey);
  const line = items[index];
  if (!line) return;

  forgetRemoved();
  // Putting a sold-out line back would be refused, so it gets no Undo
  if (!isSoldOut(line)) {
    const row = buyableItems().findIndex((item) => keyOf(item) === itemKey);
    removed = { item: { ...line }, index, row, since: Date.now() };
    undoTimeout = window.setTimeout(dismissUndo, UNDO_MS);
  }
  lowered.delete(itemKey);
  cart.removeItem(itemKey);
  await updateDisplay();
}

async function undoRemove(): Promise<void> {
  if (!removed) return;
  const { item, index } = removed;
  forgetRemoved();

  try {
    const result = await restoreCartItem(item);
    if (result.success) {
      cart.moveItem(keyOf(item), index);
      showNotification(`"${item.title}" restored`, 'success');
    } else {
      showNotification(result.message || 'Could not restore item', 'error');
    }
  } catch {
    showNotification('Could not restore item', 'error');
  }
  await updateDisplay();
}

async function updateCartItemQuantity(itemKey: string): Promise<void> {
  const item = findLine(itemKey);

  if (!item) {
    await updateDisplay();
    return;
  }

  // The label was about the quantity the page chose, not this one
  if (lowered.delete(itemKey)) {
    const note = cardOf(itemKey)?.querySelector('[data-note]');
    if (noteFor(item)) {
      if (note) note.textContent = noteFor(item);
    } else {
      note?.remove();
    }
  }

  const card = cardOf(itemKey);
  if (card) {
    const price = card.querySelector('[data-price]');
    if (price) price.innerHTML = renderPrice(item);
    const qty = card.querySelector('[data-qty]');
    if (qty) qty.textContent = String(item.quantity);
    const decrease = card.querySelector<HTMLButtonElement>(
      '[data-action="decrease"]'
    );
    if (decrease) decrease.disabled = item.quantity <= 1;
    const increase = card.querySelector<HTMLButtonElement>(
      '[data-action="increase"]'
    );
    if (increase) increase.disabled = item.quantity >= maxQuantity(item);
  }

  paintTotals();
  debouncedUpdateOrderSummary();
}

function debouncedUpdateOrderSummary(): void {
  clearTimeout(summaryUpdateTimeout);
  summaryUpdateTimeout = window.setTimeout(() => {
    updateOrderSummary();
  }, 400);
}

async function updateOrderSummary(): Promise<void> {
  // Only the newest answer may be shown
  const request = ++summaryRequest;
  const items = buyableItems();
  const subtotal = subtotalNow();
  const fulfillmentMethod = chosenMethod();

  const showEstimate = () => {
    setText('order-total-label', 'Estimated Total');
    setText('order-total', money(subtotal));
  };

  paintTotals();

  if (!fulfillmentMethod || items.length === 0) {
    setText('tax-amount', '—');
    setText('shipping-cost', '—');
    showEstimate();
    return;
  }

  setText('shipping-cost', 'Calculating…');
  showEstimate();

  try {
    const response = await fetch('/api/calculate-cart', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items, fulfillmentMethod }),
    });

    const data = await response.json();
    if (request !== summaryRequest) return;
    if (!data.success) throw new Error(data.error || 'Calculation failed');

    setText('tax-amount', money(data.tax));
    setText(
      'shipping-cost',
      data.shipping === 0 ? 'Free' : money(data.shipping)
    );
    setText('order-total-label', 'Total');
    setText('order-total', money(data.total));
  } catch (error) {
    console.error('Error calculating order summary:', error);
    if (request !== summaryRequest) return;
    setText('shipping-cost', '—');
    showEstimate();
  }
}

/** Someone else may have bought some since it went in the cart. */
async function fitToStock(items: CartItem[]): Promise<void> {
  for (const item of items) {
    const stock = stockOf(item);
    if (!stock || item.quantity <= stock) continue;
    lowered.set(keyOf(item), { from: item.quantity, to: stock });
    await cart.updateQuantity(keyOf(item), stock);
  }
}

async function updateDisplay(): Promise<void> {
  if (isUpdating) return;
  isUpdating = true;

  try {
    await loadInventoryData(cart.getItems());

    const cartLoading = document.getElementById('cart-loading');
    const emptyCart = document.getElementById('empty-cart');
    const cartContent = document.getElementById('cart-content');
    const cartItemsList = document.getElementById('cart-items-list');

    if (!emptyCart || !cartContent || !cartItemsList) return;

    if (cartLoading) cartLoading.classList.add('hidden');

    await fitToStock(cart.getItems());
    // Read after the waiting: a sale may have started or ended meanwhile
    const items = cart.getItems();
    renderedPrices = priceSignature(items);
    nothingBuyable = items.length > 0 && items.every(isSoldOut);

    // The empty state waits for the Undo row to run out
    const empty = items.length === 0 && !removed;
    emptyCart.classList.toggle('hidden', !empty);
    cartContent.classList.toggle('hidden', empty);
    document
      .getElementById('clear-cart-wrapper')
      ?.classList.toggle('hidden', items.length === 0);
    if (empty) return applyCheckoutState();

    const hasGiftCard = items.some((item: CartItem) => item.isGiftCard);
    const wrapper = document.getElementById('fulfillment-selector-wrapper');
    if (wrapper) wrapper.dataset.hasGiftCard = String(hasGiftCard);
    document.dispatchEvent(
      new CustomEvent('cart:giftcard', { detail: { hasGiftCard } })
    );

    // Sold-out lines lead: they are what needs a decision
    const rows = buyableItems().map((item) =>
      renderCard(item, maxQuantity(item), noteFor(item))
    );
    if (removed) {
      rows.splice(removed.row, 0, undoRowHtml(sanitize(removed.item.title)));
    }
    cartItemsList.innerHTML = [
      ...items.filter(isSoldOut).map(soldCard),
      ...rows,
    ].join('');
    if (removed) runUndoTimer(cartItemsList, removed.since);
    applyCheckoutState();
    updateOrderSummary();
  } catch (error) {
    console.error('Error updating cart display:', error);
  } finally {
    isUpdating = false;
    if (redrawWanted) {
      redrawWanted = false;
      redrawIfPricesChanged();
    }
  }
}

/** The cart announces a sale that started or ended under the page. */
function redrawIfPricesChanged(): void {
  if (!document.getElementById('cart-items-list')) return;
  if (isUpdating) {
    redrawWanted = true;
    return;
  }
  if (renderedPrices === null) return;
  if (priceSignature(cart.getItems()) !== renderedPrices) updateDisplay();
}

/** The delivery choice changed: new costs, and new fields to ask for. */
function onFulfillmentChange(): void {
  if (!byId('cart-items-list')) return;
  tried = false;
  applyCheckoutState();
  updateOrderSummary();
}

function handlePageLoad() {
  // Reset per-page-load state — View Transitions keeps module scope alive across
  // navigations, so stale values from a previous visit would otherwise persist. cSpell:ignore giftcard navigations
  nothingBuyable = false;
  renderedPrices = null;
  tried = false;
  listOpen = false;
  lowered = new Map();
  notify = new Map();
  forgetRemoved();

  attachEventListeners();
  updateDisplay();
}

let initialized = false;

export function init(): void {
  if (initialized) return;
  initialized = true;

  document.addEventListener('astro:page-load', handlePageLoad);
  window.addEventListener('cartUpdated', redrawIfPricesChanged);
  document.addEventListener('cart:fulfillment', onFulfillmentChange);

  if (import.meta.hot) {
    import.meta.hot.dispose(() => {
      document.removeEventListener('astro:page-load', handlePageLoad);
      window.removeEventListener('cartUpdated', redrawIfPricesChanged);
      document.removeEventListener('cart:fulfillment', onFulfillmentChange);
    });
  }
}
