/**
 * Characterization tests for cart-page-client (plan 229, extracted from the
 * hoisted script in pages/cart.astro). Each test does a fresh
 * `vi.resetModules()` + dynamic import because the module holds module-level
 * state (the `initialized` guard, `inventoryData`, `isUpdating`, the
 * fulfillment-valid flag and two debounce timers).
 *
 * The module registers an `astro:page-load` listener on `document` and writes
 * `window.updateOrderSummaryOnFulfillmentChange`; every `addEventListener` on
 * `window` and `document` is recorded in `beforeEach` and undone in
 * `afterEach`, so an earlier test's copy of the module never reacts to a later
 * test's events.
 *
 * What this script owns: rendering the cart rows, quantity changes, undo,
 * clear, the order summary (the authoritative totals come from the server,
 * `/api/calculate-cart`) and the checkout request (`/api/create-checkout`).
 * The cart itself (`@/lib/cart`) is mocked with a small stateful fake.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { CartItem } from '@/lib/cart/types';

const { state, cart, showNotification } = vi.hoisted(() => {
  const state = { items: [] as CartItem[] };
  const key = (i: CartItem) => `${i.id}:${i.variationId}`;
  const cart = {
    getItems: vi.fn(() => state.items),
    getTotal: vi.fn(() =>
      state.items.reduce(
        (sum, i) => sum + (i.saleInfo?.salePrice || i.price) * i.quantity,
        0
      )
    ),
    getItemCount: vi.fn(() =>
      state.items.reduce((sum, i) => sum + i.quantity, 0)
    ),
    updateQuantity: vi.fn(async (k: string, quantity: number) => {
      state.items = state.items.map((i) =>
        key(i) === k ? { ...i, quantity } : i
      );
    }),
    removeItem: vi.fn((k: string) => {
      state.items = state.items.filter((i) => key(i) !== k);
    }),
    addItem: vi.fn(
      async (
        item: CartItem
      ): Promise<{ success: boolean; message?: string }> => {
        state.items = [...state.items, item];
        return { success: true };
      }
    ),
    clear: vi.fn(() => {
      state.items = [];
    }),
    reconcileWithServerCart: vi.fn(),
    moveItem: vi.fn((k: string, index: number) => {
      const moved = state.items.find((i) => key(i) === k);
      if (!moved) return;
      state.items = state.items.filter((i) => i !== moved);
      state.items.splice(index, 0, moved);
    }),
  };
  return { state, cart, showNotification: vi.fn() };
});

vi.mock('@/lib/cart', () => ({ cart }));
vi.mock('@/lib/events', () => ({ showNotification }));

type Recorded = {
  target: Window | Document;
  type: string;
  listener: EventListenerOrEventListenerObject;
};
let recorded: Recorded[] = [];

function item(overrides: Partial<CartItem> = {}): CartItem {
  return {
    id: 'ITEM1',
    catalogObjectId: 'ITEM1',
    variationId: 'VAR1',
    title: 'Deck 8.0',
    price: 60,
    quantity: 1,
    image: 'https://img.example.com/deck.jpg',
    variationName: 'Black',
    ...overrides,
  };
}

const field = (id: string, type = 'text') =>
  `<div data-field><input id="${id}" type="${type}" value=""></div>`;

const FIXTURE = `
  <div id="cart-loading"></div>
  <div id="empty-cart" class="hidden"></div>
  <div id="cart-content" class="hidden">
    <span id="cart-title-count"></span>
    <button id="items-toggle" aria-expanded="false">
      <span id="items-count"></span><span id="items-sum"></span><span id="items-summary"></span>
    </button>
    <div id="items-panel" class="max-lg:hidden">
      <div id="cart-items-list"></div>
      <div id="clear-cart-wrapper" class="hidden">
        <button id="clear-cart-button">Clear</button>
      </div>
      <button id="items-done">Done, on to delivery</button>
    </div>
    <h2 id="delivery-heading"></h2>
    <div id="fulfillment-selector-wrapper" data-has-gift-card="false">
      <input type="radio" name="fulfillment" id="fulfillment-shipping" value="shipping">
      <input type="radio" name="fulfillment" id="fulfillment-pickup" value="pickup">
      <span data-shipping-cost-label></span>
      <div data-shipping-form>
        ${field('shipping-first-name')}${field('shipping-last-name')}
        ${field('shipping-email', 'email')}${field('shipping-phone', 'tel')}
        ${field('shipping-address')}${field('shipping-address2')}
        ${field('shipping-city')}
        <div data-field><select id="shipping-state"><option value=""></option><option value="TX">TX</option></select></div>
        ${field('shipping-zip')}
        <textarea id="shipping-instructions"></textarea>
      </div>
      <div data-pickup-form>
        ${field('pickup-name')}${field('pickup-email', 'email')}${field('pickup-phone', 'tel')}
        <textarea id="pickup-notes"></textarea>
      </div>
    </div>
    <div id="free-shipping"><p id="free-shipping-text"></p><div id="free-shipping-progress"></div></div>
    <span id="subtotal-label"></span><span id="subtotal">$0.00</span>
    <span id="shipping-label"></span><span id="shipping-cost">—</span>
    <span id="tax-amount">—</span>
    <span id="order-total-label">Estimated Total</span>
    <span id="order-total">$0.00</span>
    <button id="checkout-button">Continue</button>
    <p id="checkout-hint">Payment is handled by Square.</p>
  </div>
  <div id="loading-overlay" class="hidden"></div>`;

type FetchHandler = (body: unknown) => unknown | Promise<unknown>;
let handlers: Record<string, FetchHandler> = {};
const fetchMock = vi.fn();

function jsonResponse(body: unknown, ok = true, status = ok ? 200 : 500) {
  return { ok, status, json: async () => body } as Response;
}

const calcOk = (shipping = 5.99, tax = 4.5, total = 70.49) =>
  jsonResponse({ success: true, shipping, tax, total });

function defaultHandlers(): Record<string, FetchHandler> {
  return {
    '/api/cart-inventory': () => jsonResponse({ success: true, inventory: {} }),
    '/api/calculate-cart': () => calcOk(),
    '/api/create-checkout': () =>
      jsonResponse({ checkoutUrl: 'https://pay.example.com/c/1' }),
  };
}

const $ = <T extends HTMLElement = HTMLElement>(selector: string) =>
  document.querySelector(selector) as T;
const byId = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T;
const text = (id: string) => byId(id).textContent?.trim();
const hidden = (id: string) => byId(id).classList.contains('hidden');
const calls = (url: string) =>
  fetchMock.mock.calls.filter(([u]) => u === url) as [string, RequestInit][];
const bodyOf = (call: [string, RequestInit]) =>
  JSON.parse(call[1].body as string);

async function flush(): Promise<void> {
  for (let i = 0; i < 6; i++) await Promise.resolve();
  await new Promise((r) => setTimeout(r, 0));
  for (let i = 0; i < 6; i++) await Promise.resolve();
}

async function freshInit() {
  vi.resetModules();
  const mod = await import('../cart-page-client');
  mod.init();
  return mod;
}

/** Init, fire astro:page-load and let the first render finish. */
async function load(items: CartItem[] = [item()]) {
  state.items = items;
  const mod = await freshInit();
  document.dispatchEvent(new Event('astro:page-load'));
  await flush();
  return mod;
}

function chooseFulfillment(value: 'shipping' | 'pickup' | null): void {
  for (const r of document.querySelectorAll<HTMLInputElement>(
    'input[name="fulfillment"]'
  ))
    r.checked = r.value === value;
}

function fillShipping(overrides: Record<string, string> = {}): void {
  const values: Record<string, string> = {
    'shipping-first-name': 'Test',
    'shipping-last-name': 'Buyer',
    'shipping-email': 'buyer@example.com',
    'shipping-phone': '5559876543',
    'shipping-address': '123 Example St',
    'shipping-address2': 'Apt 2',
    'shipping-city': 'Austin',
    'shipping-state': 'TX',
    'shipping-zip': '78701',
    'shipping-instructions': 'Leave at door',
    ...overrides,
  };
  for (const [id, value] of Object.entries(values))
    (byId(id) as HTMLInputElement).value = value;
}

function fillPickup(): void {
  (byId('pickup-name') as HTMLInputElement).value = 'Pat Pickup';
  (byId('pickup-email') as HTMLInputElement).value = 'pat@example.com';
  (byId('pickup-phone') as HTMLInputElement).value = '5551112222';
  (byId('pickup-notes') as HTMLTextAreaElement).value = 'After 5pm';
}

let hrefValue = '';

/**
 * Every timer a test's module copy starts. The script debounces its totals
 * recalculation by 400 ms; a test that ends first would otherwise leave that
 * timer running, and it fires inside whichever later test happens to be
 * running (a stray `/api/calculate-cart` call, or extra quantity in the
 * summary). Slow CI runs hit that window; fast local runs almost never do.
 */
let startedTimers: ReturnType<typeof setTimeout>[] = [];

describe('cart-page-client', () => {
  beforeEach(() => {
    recorded = [];
    startedTimers = [];
    for (const host of new Set([window, globalThis] as const)) {
      const realSetTimeout = host.setTimeout.bind(host) as (
        ...args: Parameters<typeof setTimeout>
      ) => ReturnType<typeof setTimeout>;
      vi.spyOn(host, 'setTimeout').mockImplementation(((
        ...args: Parameters<typeof setTimeout>
      ) => {
        const id = realSetTimeout(...args);
        startedTimers.push(id);
        return id;
      }) as typeof setTimeout);
    }
    for (const target of [window, document] as const) {
      const original = target.addEventListener.bind(target) as (
        type: string,
        listener: EventListenerOrEventListenerObject,
        options?: boolean | AddEventListenerOptions
      ) => void;
      vi.spyOn(target, 'addEventListener').mockImplementation(
        (type: string, listener: unknown, options?: unknown) => {
          recorded.push({
            target,
            type,
            listener: listener as EventListenerOrEventListenerObject,
          });
          original(
            type,
            listener as EventListenerOrEventListenerObject,
            options as AddEventListenerOptions
          );
        }
      );
    }

    document.body.innerHTML = FIXTURE;
    state.items = [];
    handlers = defaultHandlers();
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      const handler = handlers[url];
      if (!handler) throw new Error(`unexpected fetch ${url}`);
      return handler(init?.body ? JSON.parse(init.body as string) : undefined);
    });
    vi.stubGlobal('fetch', fetchMock);

    for (const fn of Object.values(cart))
      (fn as ReturnType<typeof vi.fn>).mockClear();
    showNotification.mockClear();
    sessionStorage.clear();
    vi.spyOn(console, 'error').mockImplementation(() => {});

    hrefValue = 'http://localhost/cart';
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: {
        get href() {
          return hrefValue;
        },
        set href(v: string) {
          hrefValue = v;
        },
      },
    });
    delete (window as unknown as Record<string, unknown>).showModal;
  });

  afterEach(() => {
    for (const { target, type, listener } of recorded)
      target.removeEventListener(type, listener);
    vi.useRealTimers();
    // After useRealTimers, so these are real ids and clearTimeout is the real one
    for (const id of startedTimers) clearTimeout(id);
    startedTimers = [];
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  describe('test isolation', () => {
    it('leaves a recalculation debounce running when it ends', async () => {
      chooseFulfillment('shipping');
      await load([item({ quantity: 1 })]);
      $<HTMLButtonElement>('[data-action="increase"]').click();
      await flush();
    });

    it("does not see the previous test's debounce fire", async () => {
      chooseFulfillment('shipping');
      await load([item({ quantity: 1 })]);
      fetchMock.mockClear();
      await new Promise((r) => setTimeout(r, 450));
      expect(calls('/api/calculate-cart')).toHaveLength(0);
    });
  });

  describe('init', () => {
    it('registers exactly one astro:page-load listener, even when called twice', async () => {
      const mod = await freshInit();
      mod.init();
      const pageLoad = recorded.filter(
        (r) => r.target === document && r.type === 'astro:page-load'
      );
      expect(pageLoad).toHaveLength(1);
    });

    it('does nothing to the page until astro:page-load fires', async () => {
      state.items = [item()];
      await freshInit();
      await flush();
      expect(fetchMock).not.toHaveBeenCalled();
      expect(byId('cart-items-list').innerHTML).toBe('');
    });
  });

  describe('empty cart', () => {
    it('shows the empty state and hides the content', async () => {
      await load([]);
      expect(hidden('empty-cart')).toBe(false);
      expect(hidden('cart-content')).toBe(true);
      expect(hidden('cart-loading')).toBe(true);
      expect(hidden('clear-cart-wrapper')).toBe(true);
    });

    it('disables checkout', async () => {
      await load([]);
      expect(byId<HTMLButtonElement>('checkout-button').disabled).toBe(true);
    });

    it('does not ask the server for inventory or totals', async () => {
      await load([]);
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe('rendering items', () => {
    it('shows the content, the clear button and the subtotal', async () => {
      await load([item({ quantity: 2 })]);
      expect(hidden('empty-cart')).toBe(true);
      expect(hidden('cart-content')).toBe(false);
      expect(hidden('clear-cart-wrapper')).toBe(false);
      expect(text('subtotal')).toBe('$120.00');
    });

    it('renders one container per line with its product link, title and variation', async () => {
      await load([
        item(),
        item({ id: 'ITEM2', variationId: 'VAR2', title: 'Wheels 52mm' }),
      ]);
      const rows = document.querySelectorAll('[data-item-container]');
      expect(rows).toHaveLength(2);
      expect((rows[0] as HTMLElement).dataset.itemContainer).toBe('ITEM1:VAR1');
      expect(rows[0].querySelector('a')?.getAttribute('href')).toBe(
        '/product/deck-80?variant=black'
      );
      expect(rows[0].textContent).toContain('Black');
      expect(rows[1].textContent).toContain('Wheels 52mm');
    });

    it('escapes HTML in titles, variation names and image URLs', async () => {
      await load([
        item({
          title: '<img src=x onerror=alert(1)>',
          variationName: '"><script>x</script>',
          image: 'https://img.example.com/a.jpg" onerror="alert(1)',
        }),
      ]);
      const list = byId('cart-items-list');
      expect(list.querySelector('script')).toBeNull();
      expect(list.innerHTML).toContain('&lt;img src=x onerror=alert(1)&gt;');
      expect(list.querySelector('img[onerror]')).toBeNull();
      expect(list.querySelector('h3')?.textContent?.trim()).toBe(
        '<img src=x onerror=alert(1)>'
      );
      const img = list.querySelector('img[data-shimmer-placeholder]');
      expect(img?.getAttribute('onerror')).toBeNull();
      expect(decodeURIComponent(img!.getAttribute('src')!)).toContain(
        'https://img.example.com/a.jpg'
      );
    });

    it('uses the logo image when the item has no image', async () => {
      await load([item({ image: undefined })]);
      const img = byId('cart-items-list').querySelector('img');
      expect(img?.getAttribute('src')).toMatch(/^data:/);
      expect(
        byId('cart-items-list').querySelector('[data-shimmer-placeholder]')
      ).toBeNull();
    });

    it('prices the line at the sale price and labels it with the discount', async () => {
      await load([
        item({
          price: 100,
          quantity: 2,
          saleInfo: {
            salePrice: 80,
            originalPrice: 100,
            discountPercent: 20,
          } as CartItem['saleInfo'],
        }),
      ]);
      const row = $('[data-item-container]');
      expect(row.textContent).toContain('$160.00');
      expect(row.textContent).toContain('$200.00');
      expect(row.textContent).toContain('$80.00 each');
      expect(row.textContent).toContain('20% Off');
      expect(text('subtotal')).toBe('$160.00');
    });

    it('works out the discount when saleInfo has no discountPercent', async () => {
      await load([
        item({
          price: 100,
          saleInfo: {
            salePrice: 75,
            originalPrice: 100,
          } as CartItem['saleInfo'],
        }),
      ]);
      expect($('[data-item-container]').textContent).toContain('25% Off');
    });

    it('tells the fulfillment selector whether the cart holds a gift card', async () => {
      const seen: boolean[] = [];
      document.addEventListener('cart:giftcard', (e) =>
        seen.push((e as CustomEvent).detail.hasGiftCard)
      );
      await load([item({ isGiftCard: true })]);
      expect(seen).toEqual([true]);
      expect(byId('fulfillment-selector-wrapper').dataset.hasGiftCard).toBe(
        'true'
      );
    });

    it('reports no gift card for an ordinary cart', async () => {
      await load([item()]);
      expect(byId('fulfillment-selector-wrapper').dataset.hasGiftCard).toBe(
        'false'
      );
    });
  });

  describe('inventory', () => {
    it('asks for inventory of the non-gift-card variations only', async () => {
      await load([
        item(),
        item({ id: 'G', variationId: 'GV', isGiftCard: true }),
      ]);
      const [call] = calls('/api/cart-inventory');
      expect(call[1].method).toBe('POST');
      expect(bodyOf(call)).toEqual({ variationIds: ['VAR1'] });
    });

    it('stops increase at the stock', async () => {
      handlers['/api/cart-inventory'] = () =>
        jsonResponse({ success: true, inventory: { VAR1: 3 } });
      await load([item({ quantity: 3 })]);
      expect($<HTMLButtonElement>('[data-action="increase"]').disabled).toBe(
        true
      );
    });

    it('shows "Out of Stock" and offers no quantity at zero', async () => {
      handlers['/api/cart-inventory'] = () =>
        jsonResponse({ success: true, inventory: { VAR1: 0 } });
      await load([item()]);
      expect($('[data-item-container]').textContent).toContain('Out of Stock');
      expect(document.querySelector('[data-action="increase"]')).toBeNull();
    });

    it('disables increase when the quantity reaches the stock', async () => {
      handlers['/api/cart-inventory'] = () =>
        jsonResponse({ success: true, inventory: { VAR1: 2 } });
      await load([item({ quantity: 2 })]);
      expect($<HTMLButtonElement>('[data-action="increase"]').disabled).toBe(
        true
      );
    });

    it('disables decrease at quantity 1', async () => {
      await load([item({ quantity: 1 })]);
      expect($<HTMLButtonElement>('[data-action="decrease"]').disabled).toBe(
        true
      );
    });

    it.each([1, 9, 10])('does not count down the stock at %i', async (n) => {
      handlers['/api/cart-inventory'] = () =>
        jsonResponse({ success: true, inventory: { VAR1: n } });
      await load([item()]);
      const t = $('[data-item-container]').textContent;
      expect(t).not.toContain('left');
      expect(t).not.toContain('Out of Stock');
    });

    it('assumes 99 in stock when the inventory request fails', async () => {
      handlers['/api/cart-inventory'] = () => jsonResponse({}, false, 500);
      await load([item({ quantity: 98 })]);
      const up = () => $<HTMLButtonElement>('[data-action="increase"]');
      expect(up().disabled).toBe(false);
      up().click();
      await flush();
      expect(up().disabled).toBe(true);
    });

    it('assumes 99 in stock when the response says it failed', async () => {
      handlers['/api/cart-inventory'] = () =>
        jsonResponse({ success: false, error: 'nope' });
      await load([item({ quantity: 98 })]);
      const up = () => $<HTMLButtonElement>('[data-action="increase"]');
      expect(up().disabled).toBe(false);
      up().click();
      await flush();
      expect(up().disabled).toBe(true);
    });

    it('lets a gift card go up to ten regardless of stock', async () => {
      await load([item({ isGiftCard: true, quantity: 9 })]);
      expect($<HTMLButtonElement>('[data-action="increase"]').disabled).toBe(
        false
      );
      await load([item({ isGiftCard: true, quantity: 10 })]);
      expect($<HTMLButtonElement>('[data-action="increase"]').disabled).toBe(
        true
      );
    });
  });

  describe('quantity buttons', () => {
    it('increase adds one and updates the totals in place', async () => {
      await load([item({ quantity: 1 })]);
      $<HTMLButtonElement>('[data-action="increase"]').click();
      await flush();
      expect(cart.updateQuantity).toHaveBeenCalledWith('ITEM1:VAR1', 2);
      expect($('[data-qty]').textContent).toBe('2');
      expect(text('subtotal')).toBe('$120.00');
    });

    it('increase past the stock is refused with a message', async () => {
      handlers['/api/cart-inventory'] = () =>
        jsonResponse({ success: true, inventory: { VAR1: 1 } });
      await load([item({ quantity: 1 })]);
      // the button is disabled, so drive the handler by enabling it
      const btn = $<HTMLButtonElement>('[data-action="increase"]');
      btn.disabled = false;
      btn.click();
      await flush();
      expect(cart.updateQuantity).not.toHaveBeenCalled();
      expect(showNotification).toHaveBeenCalledWith(
        'Only 1 available',
        'error'
      );
    });

    it('increase up to exactly the stock is allowed', async () => {
      handlers['/api/cart-inventory'] = () =>
        jsonResponse({ success: true, inventory: { VAR1: 2 } });
      await load([item({ quantity: 1 })]);
      $<HTMLButtonElement>('[data-action="increase"]').click();
      await flush();
      expect(cart.updateQuantity).toHaveBeenCalledWith('ITEM1:VAR1', 2);
      expect(showNotification).not.toHaveBeenCalled();
    });

    it('decrease takes one off when more than one', async () => {
      await load([item({ quantity: 3 })]);
      $<HTMLButtonElement>('[data-action="decrease"]').click();
      await flush();
      expect(cart.updateQuantity).toHaveBeenCalledWith('ITEM1:VAR1', 2);
      expect(cart.removeItem).not.toHaveBeenCalled();
    });

    it('decrease at 1 is disabled in the markup, so nothing happens', async () => {
      await load([item({ quantity: 1 })]);
      $<HTMLButtonElement>('[data-action="decrease"]').click();
      await flush();
      expect(cart.updateQuantity).not.toHaveBeenCalled();
      expect(cart.removeItem).not.toHaveBeenCalled();
    });

    it('updates the line subtotal and the buttons after a change', async () => {
      await load([item({ quantity: 1 })]);
      $<HTMLButtonElement>('[data-action="increase"]').click();
      await flush();
      expect($<HTMLButtonElement>('[data-action="decrease"]').disabled).toBe(
        false
      );
    });

    it('clicking the SVG inside a button still counts (closest)', async () => {
      await load([item({ quantity: 1 })]);
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      $('[data-action="increase"]').appendChild(svg);
      svg.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();
      expect(cart.updateQuantity).toHaveBeenCalledWith('ITEM1:VAR1', 2);
    });

    it('shows an error when the cart throws', async () => {
      await load([item({ quantity: 1 })]);
      cart.updateQuantity.mockRejectedValueOnce(new Error('boom'));
      $<HTMLButtonElement>('[data-action="increase"]').click();
      await flush();
      expect(showNotification).toHaveBeenCalledWith(
        'Error updating cart',
        'error'
      );
    });
  });

  describe('remove and undo', () => {
    const two = () => [
      item(),
      item({ id: 'B', variationId: 'VB', title: 'Grip' }),
    ];
    const press = async (action: string) => {
      $<HTMLButtonElement>(`[data-action="${action}"]`).click();
      await flush();
    };
    const lines = () => document.querySelectorAll('[data-item-container]');

    it('Undo puts the item back and says so', async () => {
      await load(two());
      await press('remove');
      expect(cart.removeItem).toHaveBeenCalledWith('ITEM1:VAR1');
      await press('undo');
      expect(cart.addItem).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'ITEM1' })
      );
      expect(showNotification).toHaveBeenLastCalledWith(
        '"Deck 8.0" restored',
        'success'
      );
      expect(lines()).toHaveLength(2);
    });

    it('Undo sets the quantity when the item is already back in the cart', async () => {
      await load([item({ quantity: 2 }), item({ id: 'B', variationId: 'VB' })]);
      await press('remove');
      state.items = [...state.items, item({ quantity: 1 })];
      await press('undo');
      expect(cart.updateQuantity).toHaveBeenCalledWith('ITEM1:VAR1', 2);
      expect(cart.addItem).not.toHaveBeenCalled();
    });

    it.each([
      [{ success: false, message: 'Out of stock now' }, 'Out of stock now'],
      [{ success: false }, 'Could not restore item'],
    ])(
      'Undo says why the item cannot be restored: %o',
      async (result, said) => {
        await load(two());
        await press('remove');
        cart.addItem.mockResolvedValueOnce(result);
        await press('undo');
        expect(showNotification).toHaveBeenLastCalledWith(said, 'error');
      }
    );

    it('Undo reports a throw from the cart', async () => {
      await load(two());
      await press('remove');
      cart.addItem.mockRejectedValueOnce(new Error('x'));
      await press('undo');
      expect(showNotification).toHaveBeenLastCalledWith(
        'Could not restore item',
        'error'
      );
    });

    it('decrease on a quantity of one (button forced on) removes, with Undo', async () => {
      await load(two());
      $<HTMLButtonElement>('[data-action="decrease"]').disabled = false;
      await press('decrease');
      expect(cart.removeItem).toHaveBeenCalledWith('ITEM1:VAR1');
      expect(document.querySelector('[data-undo-row]')).not.toBeNull();
    });
  });

  describe("a line's own subtotal after its quantity changes (plan 238)", () => {
    const row = () => $('[data-item-container]').textContent ?? '';

    it('follows the + button', async () => {
      await load([item({ price: 60, quantity: 1 })]);
      expect(row()).toContain('$60.00');
      $<HTMLButtonElement>('[data-action="increase"]').click();
      await flush();
      expect(row()).toContain('$120.00');
      expect(text('subtotal')).toBe('$120.00');
    });

    it('follows the - button', async () => {
      await load([item({ price: 60, quantity: 3 })]);
      expect(row()).toContain('$180.00');
      $<HTMLButtonElement>('[data-action="decrease"]').click();
      await flush();
      expect(row()).toContain('$120.00');
      expect(row()).not.toContain('$180.00');
    });

    it('uses the sale price', async () => {
      await load([
        item({
          price: 100,
          quantity: 1,
          saleInfo: {
            salePrice: 80,
            originalPrice: 100,
            discountPercent: 20,
          } as CartItem['saleInfo'],
        }),
      ]);
      $<HTMLButtonElement>('[data-action="increase"]').click();
      await flush();
      expect(row()).toContain('$160.00');
    });

    it('changes only the line that was edited', async () => {
      await load([
        item({ price: 60, quantity: 1 }),
        item({
          id: 'B',
          variationId: 'VB',
          title: 'Grip',
          price: 7,
          quantity: 1,
        }),
      ]);
      $<HTMLButtonElement>('[data-action="increase"]').click();
      await flush();
      const rows = document.querySelectorAll('[data-item-container]');
      expect(rows[0].textContent).toContain('$120.00');
      expect(rows[1].textContent).toContain('$7.00');
      expect(rows[1].textContent).not.toContain('$14.00');
    });
  });

  describe('order summary', () => {
    it('without a fulfillment choice shows dashes and an estimate', async () => {
      await load([item({ quantity: 2 })]);
      expect(text('tax-amount')).toBe('—');
      expect(text('shipping-cost')).toBe('—');
      expect(text('order-total-label')).toBe('Estimated Total');
      expect(text('order-total')).toBe('$120.00');
      expect(calls('/api/calculate-cart')).toHaveLength(0);
    });

    it('asks the server and shows its shipping, tax and total', async () => {
      chooseFulfillment('shipping');
      await load([item()]);
      const [call] = calls('/api/calculate-cart');
      expect(bodyOf(call)).toEqual({
        items: state.items,
        fulfillmentMethod: 'shipping',
      });
      expect(text('shipping-cost')).toBe('$5.99');
      expect(text('tax-amount')).toBe('$4.50');
      expect(text('order-total')).toBe('$70.49');
      expect(text('order-total-label')).toBe('Total');
    });

    it('shows FREE when the server says shipping is zero', async () => {
      handlers['/api/calculate-cart'] = () => calcOk(0, 5, 65);
      chooseFulfillment('shipping');
      await load([item()]);
      expect(text('shipping-cost')).toBe('Free');
    });

    it('shows Calculating… while the request is out', async () => {
      let release: (r: Response) => void = () => {};
      handlers['/api/calculate-cart'] = () =>
        new Promise<Response>((r) => (release = r));
      chooseFulfillment('pickup');
      await load([item()]);
      expect(text('shipping-cost')).toBe('Calculating…');
      release(calcOk(0, 4, 64));
      await flush();
      expect(text('shipping-cost')).toBe('Free');
    });

    it('falls back to the estimate when the server errors', async () => {
      handlers['/api/calculate-cart'] = () =>
        jsonResponse({ success: false, error: 'bad' });
      chooseFulfillment('shipping');
      await load([item()]);
      expect(text('shipping-cost')).toBe('—');
      expect(text('order-total-label')).toBe('Estimated Total');
      expect(text('order-total')).toBe('$60.00');
    });

    it('falls back to the estimate when the request throws', async () => {
      handlers['/api/calculate-cart'] = () => {
        throw new Error('offline');
      };
      chooseFulfillment('shipping');
      await load([item()]);
      expect(text('order-total')).toBe('$60.00');
    });

    it('a quantity change recalculates once, 400 ms later', async () => {
      chooseFulfillment('shipping');
      await load([item({ quantity: 1 })]);
      fetchMock.mockClear();
      vi.useFakeTimers();
      $<HTMLButtonElement>('[data-action="increase"]').click();
      await vi.advanceTimersByTimeAsync(0);
      $<HTMLButtonElement>('[data-action="increase"]').click();
      await vi.advanceTimersByTimeAsync(399);
      expect(calls('/api/calculate-cart')).toHaveLength(0);
      await vi.advanceTimersByTimeAsync(1);
      expect(calls('/api/calculate-cart')).toHaveLength(1);
    });
  });

  describe('checkout', () => {
    async function ready(
      method: 'shipping' | 'pickup' | null = 'shipping',
      items: CartItem[] = [item({ quantity: 2 })]
    ) {
      chooseFulfillment(method);
      await load(items);
      fetchMock.mockClear();
    }
    const click = async (id = 'checkout-button') => {
      byId(id).click();
      await flush();
    };

    it('leaves an empty second address line and instructions out', async () => {
      await ready('shipping');
      fillShipping({ 'shipping-address2': '', 'shipping-instructions': '' });
      await click();
      const body = bodyOf(calls('/api/create-checkout')[0]);
      expect(body.shippingAddress.street2).toBeUndefined();
      expect(body.shippingAddress.instructions).toBeUndefined();
    });

    it('sends the pickup contact for pickup', async () => {
      await ready('pickup');
      fillPickup();
      await click();
      const body = bodyOf(calls('/api/create-checkout')[0]);
      expect(body.fulfillmentMethod).toBe('pickup');
      expect(body.pickupContact).toEqual({
        name: 'Pat Pickup',
        email: 'pat@example.com',
        phone: '5551112222',
        notes: 'After 5pm',
      });
      expect(body.shippingAddress).toBeUndefined();
    });

    it('refuses an empty cart', async () => {
      await ready('shipping');
      state.items = [];
      await click();
      expect(showNotification).toHaveBeenCalledWith(
        'Your cart is empty',
        'error'
      );
      expect(calls('/api/create-checkout')).toHaveLength(0);
    });

    it('asks for a fulfillment method when none is chosen', async () => {
      await ready('shipping');
      chooseFulfillment(null);
      await click();
      expect(showNotification).toHaveBeenCalledWith(
        'Please choose a fulfillment method',
        'error'
      );
      expect(calls('/api/create-checkout')).toHaveLength(0);
    });

    it.each([
      'shipping-first-name',
      'shipping-last-name',
      'shipping-email',
      'shipping-phone',
      'shipping-address',
      'shipping-city',
      'shipping-state',
      'shipping-zip',
    ])('refuses shipping without %s and says which', async (id) => {
      await ready('shipping');
      fillShipping({ [id]: '   ' });
      await click();
      expect(text('checkout-hint')).toMatch(
        /^(Add|Check) your .+ to continue\.$/
      );
      expect(calls('/api/create-checkout')).toHaveLength(0);
    });

    it.each(['pickup-name', 'pickup-email', 'pickup-phone'])(
      'refuses pickup without %s and says which',
      async (id) => {
        await ready('pickup');
        fillPickup();
        (byId(id) as HTMLInputElement).value = '';
        await click();
        expect(text('checkout-hint')).toMatch(
          /^(Add|Check) your .+ to continue\.$/
        );
        expect(calls('/api/create-checkout')).toHaveLength(0);
      }
    );

    it('does not require the second address line or instructions', async () => {
      await ready('shipping');
      fillShipping({ 'shipping-address2': '', 'shipping-instructions': '' });
      await click();
      expect(calls('/api/create-checkout')).toHaveLength(1);
    });

    it('reports a missing shipping form', async () => {
      await ready('shipping');
      $('[data-shipping-form]').remove();
      await click();
      expect(showNotification).toHaveBeenCalledWith(
        'Shipping form not found',
        'error'
      );
    });

    it('reports a missing pickup form', async () => {
      await ready('pickup');
      $('[data-pickup-form]').remove();
      await click();
      expect(showNotification).toHaveBeenCalledWith(
        'Pick up form not found',
        'error'
      );
    });

    it('shows the server error when checkout is refused', async () => {
      await ready('shipping');
      fillShipping();
      handlers['/api/create-checkout'] = () =>
        jsonResponse({ error: 'Out of stock: Deck' }, false, 409);
      await click();
      expect(showNotification).toHaveBeenCalledWith(
        'Out of stock: Deck',
        'error'
      );
      expect(hrefValue).toBe('http://localhost/cart');
    });

    it('says "Checkout failed" when the refusal has no message', async () => {
      await ready('shipping');
      fillShipping();
      handlers['/api/create-checkout'] = () => jsonResponse({}, false, 500);
      await click();
      expect(showNotification).toHaveBeenCalledWith('Checkout failed', 'error');
    });

    it('does not redirect without a checkout URL', async () => {
      await ready('shipping');
      fillShipping();
      handlers['/api/create-checkout'] = () => jsonResponse({});
      await click();
      expect(showNotification).toHaveBeenCalledWith(
        'No checkout URL returned',
        'error'
      );
      expect(hrefValue).toBe('http://localhost/cart');
    });

    it('uses a generic message when the request throws a non-Error', async () => {
      await ready('shipping');
      fillShipping();
      handlers['/api/create-checkout'] = () => {
        throw 'nope';
      };
      await click();
      expect(showNotification).toHaveBeenCalledWith(
        'Checkout failed. Please try again.',
        'error'
      );
    });

    it('reconciles the cart when the server adjusted it', async () => {
      await ready('shipping');
      fillShipping();
      const adjusted = [item({ quantity: 1 })];
      handlers['/api/create-checkout'] = () =>
        jsonResponse({
          checkoutUrl: 'https://pay.example.com/c/2',
          cartUpdated: true,
          adjustedCart: adjusted,
        });
      await click();
      expect(cart.reconcileWithServerCart).toHaveBeenCalledWith(adjusted);
    });

    it('reconciles with an empty list when the server sent none', async () => {
      await ready('shipping');
      fillShipping();
      handlers['/api/create-checkout'] = () =>
        jsonResponse({
          checkoutUrl: 'https://pay.example.com/c/2',
          cartUpdated: true,
        });
      await click();
      expect(cart.reconcileWithServerCart).toHaveBeenCalledWith([]);
    });

    it('shows a stock message and waits three seconds before redirecting', async () => {
      await ready('shipping');
      fillShipping();
      handlers['/api/create-checkout'] = () =>
        jsonResponse({
          checkoutUrl: 'https://pay.example.com/c/3',
          stockMessage: 'Quantity reduced',
        });
      vi.useFakeTimers();
      byId('checkout-button').click();
      await vi.advanceTimersByTimeAsync(2999);
      expect(showNotification).toHaveBeenCalledWith(
        'Quantity reduced',
        'error'
      );
      expect(hrefValue).toBe('http://localhost/cart');
      await vi.advanceTimersByTimeAsync(1);
      expect(hrefValue).toBe('https://pay.example.com/c/3');
    });

    it('remembers the pending order id for the confirmation page', async () => {
      await ready('shipping');
      fillShipping();
      handlers['/api/create-checkout'] = () =>
        jsonResponse({
          checkoutUrl: 'https://pay.example.com/c/4',
          orderId: 'ORDER9',
        });
      await click();
      expect(sessionStorage.getItem('square-pending-orderId')).toBe('ORDER9');
    });

    it('stores nothing when there is no order id', async () => {
      await ready('shipping');
      fillShipping();
      await click();
      expect(sessionStorage.getItem('square-pending-orderId')).toBeNull();
    });

    it('shows the loading overlay during the request and hides it after', async () => {
      await ready('shipping');
      fillShipping();
      let release: (r: Response) => void = () => {};
      handlers['/api/create-checkout'] = () =>
        new Promise<Response>((r) => (release = r));
      byId('checkout-button').click();
      await flush();
      expect(hidden('loading-overlay')).toBe(false);
      expect(byId('loading-overlay').classList.contains('flex')).toBe(true);
      release(jsonResponse({ checkoutUrl: 'https://pay.example.com/c/5' }));
      await flush();
      expect(hidden('loading-overlay')).toBe(true);
      expect(byId('loading-overlay').classList.contains('flex')).toBe(false);
    });

    it('hides the overlay after a failure too', async () => {
      await ready('shipping');
      fillShipping();
      handlers['/api/create-checkout'] = () => jsonResponse({}, false, 500);
      await click();
      expect(hidden('loading-overlay')).toBe(true);
    });
  });

  describe('clear cart', () => {
    const click = async () => {
      byId('clear-cart-button').click();
      await flush();
    };

    it('says so when the cart is already empty', async () => {
      await load([item()]);
      state.items = [];
      await click();
      expect(showNotification).toHaveBeenCalledWith(
        'Cart is already empty',
        'error'
      );
    });

    it('asks through the site modal when there is one (single item)', async () => {
      const showModal = vi.fn();
      (window as unknown as Record<string, unknown>).showModal = showModal;
      await load([item()]);
      await click();
      expect(showModal).toHaveBeenCalledWith(
        'Remove Item',
        'Are you sure you want to remove "Deck 8.0" from your cart?',
        expect.any(Function),
        'Remove',
        'Cancel'
      );
    });

    it('words the question for several items by count', async () => {
      const showModal = vi.fn();
      (window as unknown as Record<string, unknown>).showModal = showModal;
      await load([item({ quantity: 2 }), item({ id: 'B', variationId: 'VB' })]);
      await click();
      expect(showModal).toHaveBeenCalledWith(
        'Clear Cart',
        'Are you sure you want to remove all 3 items from your cart?',
        expect.any(Function),
        'Remove',
        'Cancel'
      );
    });

    it('falls back to the browser confirm when there is no modal', async () => {
      const confirmFn = vi.fn(() => false);
      vi.stubGlobal('confirm', confirmFn);
      await load([item()]);
      await click();
      expect(confirmFn).toHaveBeenCalledWith(
        'Remove Item\n\nAre you sure you want to remove "Deck 8.0" from your cart?'
      );
      expect(cart.clear).not.toHaveBeenCalled();
    });

    it('does nothing when the browser confirm is declined', async () => {
      vi.stubGlobal('confirm', () => false);
      await load([item()]);
      await click();
      expect(cart.clear).not.toHaveBeenCalled();
    });

    it('confirming clears the cart, shows the empty state', async () => {
      vi.stubGlobal('confirm', () => true);
      await load([item({ quantity: 2 }), item({ id: 'B', variationId: 'VB' })]);
      await click();
      expect(cart.clear).toHaveBeenCalled();
      expect(hidden('empty-cart')).toBe(false);
      expect(showNotification).toHaveBeenCalledWith(
        'Cart cleared',
        'success',
        10000,
        expect.objectContaining({ label: 'Undo' })
      );
    });

    it('names the item when a single item is removed', async () => {
      vi.stubGlobal('confirm', () => true);
      await load([item()]);
      await click();
      expect(showNotification).toHaveBeenCalledWith(
        '"Deck 8.0" removed',
        'success',
        10000,
        expect.objectContaining({ label: 'Undo' })
      );
    });

    it('Undo restores every item and says how many', async () => {
      vi.stubGlobal('confirm', () => true);
      await load([item(), item({ id: 'B', variationId: 'VB', title: 'Grip' })]);
      await click();
      const action = showNotification.mock.calls.at(-1)![3] as {
        onClick: () => Promise<void>;
      };
      await action.onClick();
      await flush();
      expect(cart.addItem).toHaveBeenCalledTimes(2);
      expect(showNotification).toHaveBeenLastCalledWith(
        '2 items restored',
        'success'
      );
      expect(document.querySelectorAll('[data-item-container]')).toHaveLength(
        2
      );
    });

    it('Undo of a single item names it', async () => {
      vi.stubGlobal('confirm', () => true);
      await load([item()]);
      await click();
      const action = showNotification.mock.calls.at(-1)![3] as {
        onClick: () => Promise<void>;
      };
      await action.onClick();
      await flush();
      expect(showNotification).toHaveBeenLastCalledWith(
        '"Deck 8.0" restored',
        'success'
      );
    });

    it('Undo reports a failure', async () => {
      vi.stubGlobal('confirm', () => true);
      await load([item()]);
      await click();
      const action = showNotification.mock.calls.at(-1)![3] as {
        onClick: () => Promise<void>;
      };
      cart.addItem.mockRejectedValueOnce(new Error('x'));
      await action.onClick();
      expect(showNotification).toHaveBeenLastCalledWith(
        'Could not restore cart items',
        'error'
      );
    });
  });

  describe('page-load', () => {
    it('re-renders on every page-load without adding listeners twice', async () => {
      await load([item()]);
      state.items = [item({ title: 'Wheels' })];
      document.dispatchEvent(new Event('astro:page-load'));
      await flush();
      expect($('[data-item-container]').textContent).toContain('Wheels');
      // one click must do one checkout, not one per page-load
      chooseFulfillment('shipping');
      fillShipping();
      fetchMock.mockClear();
      byId('checkout-button').click();
      await flush();
      expect(calls('/api/create-checkout').length).toBe(1);
    });

    it('ignores an update that starts while one is running', async () => {
      let release: (r: Response) => void = () => {};
      handlers['/api/cart-inventory'] = () =>
        new Promise<Response>((r) => (release = r));
      state.items = [item()];
      await freshInit();
      document.dispatchEvent(new Event('astro:page-load'));
      document.dispatchEvent(new Event('astro:page-load'));
      await flush();
      expect(calls('/api/cart-inventory')).toHaveLength(1);
      release(jsonResponse({ success: true, inventory: {} }));
      await flush();
    });

    it('gives up quietly when the cart markup is missing', async () => {
      document.body.innerHTML = '<div id="cart-loading"></div>';
      state.items = [item()];
      await freshInit();
      document.dispatchEvent(new Event('astro:page-load'));
      await flush();
      expect(byId('cart-loading').classList.contains('hidden')).toBe(false);
    });
  });

  describe('a sold-out line', () => {
    const live = item({ id: 'B', variationId: 'VB', title: 'Grip', price: 10 });
    const soldOut = () => {
      handlers['/api/cart-inventory'] = () =>
        jsonResponse({ success: true, inventory: { VAR1: 0, VB: 5 } });
    };

    it('is left out of the subtotal and the server total', async () => {
      soldOut();
      chooseFulfillment('shipping');
      await load([item(), live]);
      expect(text('subtotal')).toBe('$10.00');
      const [call] = calls('/api/calculate-cart');
      expect(
        (bodyOf(call).items as CartItem[]).map((i) => i.variationId)
      ).toEqual(['VB']);
    });

    it('is not sent to checkout', async () => {
      soldOut();
      await load([item(), live]);
      chooseFulfillment('pickup');
      fillPickup();
      byId<HTMLButtonElement>('checkout-button').click();
      await flush();
      const [call] = calls('/api/create-checkout');
      expect(
        (bodyOf(call).items as CartItem[]).map((i) => i.variationId)
      ).toEqual(['VB']);
    });

    it('keeps checkout off when nothing else is in the cart', async () => {
      soldOut();
      chooseFulfillment('shipping');
      await load([item()]);
      expect(byId<HTMLButtonElement>('checkout-button').disabled).toBe(true);
      expect(text('checkout-hint')).toBe(
        'Nothing in your cart can be bought right now.'
      );
      expect(calls('/api/calculate-cart')).toHaveLength(0);
      expect(text('order-total')).toBe('$0.00');
    });
  });

  describe('stock that could not be checked', () => {
    it('does not read as sold out', async () => {
      handlers['/api/cart-inventory'] = () =>
        jsonResponse({
          success: true,
          inventory: { VAR1: 0 },
          unknown: ['VAR1'],
        });
      await load([item()]);
      expect($('[data-item-container]').textContent).not.toContain(
        'Out of Stock'
      );
      expect(text('subtotal')).toBe('$60.00');
    });
  });

  describe('a price that changes under the page', () => {
    const onSale = () =>
      item({
        saleInfo: { originalPrice: 60, salePrice: 10, discountPercent: 83 },
      });

    it('keeps the subtotal in step when a sale ends during the first load', async () => {
      const line = onSale();
      handlers['/api/cart-inventory'] = () => {
        delete line.saleInfo;
        return jsonResponse({ success: true, inventory: {} });
      };
      await load([line]);
      expect($('[data-line-subtotal]').textContent?.trim()).toBe('$60.00');
      expect(text('subtotal')).toBe('$60.00');
    });

    it('redraws when the cart reports a new price later', async () => {
      await load([onSale()]);
      state.items = [item()];
      window.dispatchEvent(new CustomEvent('cartUpdated'));
      await flush();
      expect($('[data-line-subtotal]').textContent?.trim()).toBe('$60.00');
      expect(text('subtotal')).toBe('$60.00');
    });

    it('leaves the rows alone when nothing about the price changed', async () => {
      await load([item()]);
      const row = $('[data-item-container]');
      window.dispatchEvent(new CustomEvent('cartUpdated'));
      await flush();
      expect($('[data-item-container]')).toBe(row);
    });
  });

  describe('what a row says', () => {
    const rowText = () =>
      $('[data-item-container]').textContent!.replace(/\s+/g, ' ');

    it('names the unit each one is sold in', async () => {
      await load([item({ quantity: 2, price: 8.95, unit: 'pair' })]);
      expect(rowText()).toContain('$8.95 pair');
      expect(rowText()).not.toContain('each');
    });

    it('does not repeat the price for a single item', async () => {
      await load([item()]);
      expect(rowText()).not.toContain('each');
      expect(rowText().match(/\$60\.00/g)).toHaveLength(1);
    });

    it('adds the unit price once there are two, and drops it again', async () => {
      await load([item()]);
      $<HTMLButtonElement>('[data-action="increase"]').click();
      await flush();
      expect(rowText()).toContain('$60.00 each');
      $<HTMLButtonElement>('[data-action="decrease"]').click();
      await flush();
      expect(rowText()).not.toContain('each');
    });

    it('links to the choice that is in the cart', async () => {
      await load([item({ variationName: 'Medium, Sand' })]);
      expect($('[data-item-container] h3 a').getAttribute('href')).toBe(
        '/product/deck-80?variant=medium-sand'
      );
    });
  });

  describe('the redesigned page', () => {
    const SOLD = {
      '/api/cart-inventory': () =>
        jsonResponse({ success: true, inventory: { VAR2: 0 } }),
    };
    const two = () => [
      item(),
      item({ id: 'ITEM2', variationId: 'VAR2', title: 'Wheels 52mm' }),
    ];
    const rows = () => [
      ...document.querySelectorAll<HTMLElement>('#cart-items-list > *'),
    ];
    const click = async (selector: string) => {
      $<HTMLButtonElement>(selector).click();
      await flush();
    };
    const summary = () => text('items-summary');

    it('shows a quantity as a figure between the buttons', async () => {
      await load([item({ quantity: 2 })]);
      expect($('[data-qty]').textContent).toBe('2');
    });

    it('puts a sold-out line first, labelled, with notify and dismiss', async () => {
      Object.assign(handlers, SOLD);
      await load(two());

      const sold = rows()[0];
      expect(sold.textContent).toContain('Wheels 52mm');
      expect(sold.textContent).toContain('Out of Stock');
      expect(sold.textContent).toContain('Not in order');
      expect(sold.querySelector('[data-action="notify"]')).not.toBeNull();
      expect(sold.querySelector('[data-action="dismiss"]')).not.toBeNull();
      expect(sold.querySelector('[data-qty]')).toBeNull();
    });

    it('Dismiss takes the sold-out line out, with nothing to undo', async () => {
      Object.assign(handlers, SOLD);
      await load(two());
      await click('[data-action="dismiss"]');

      expect(cart.removeItem).toHaveBeenCalledWith('ITEM2:VAR2');
      expect(document.querySelector('[data-undo-row]')).toBeNull();
    });

    it('Email me asks for an address, signs up for that line and says so', async () => {
      Object.assign(handlers, SOLD);
      await load(two());
      const posted: FormData[] = [];
      fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
        if (url === '/api/back-in-stock') {
          posted.push(init?.body as FormData);
          return jsonResponse({ success: true });
        }
        return jsonResponse({ success: true, inventory: { VAR2: 0 } });
      });

      await click('[data-action="notify"]');
      $<HTMLInputElement>('[data-notify-email]').value = 'pat@example.com';
      await click('[data-action="send"]');

      expect(posted[0].get('email')).toBe('pat@example.com');
      expect(posted[0].get('product_id')).toBe('ITEM2');
      expect(posted[0].get('variation_id')).toBe('VAR2');
      expect(posted[0].get('product_title')).toBe('Wheels 52mm');
      expect(rows()[0].textContent).toContain("We'll email you.");
    });

    it('keeps the address and says why when signing up is refused', async () => {
      Object.assign(handlers, SOLD);
      await load(two());
      await click('[data-action="notify"]');
      handlers['/api/back-in-stock'] = () =>
        jsonResponse({ error: 'Too many requests.' }, false, 429);
      fetchMock.mockImplementation(async (url: string) =>
        handlers[url](undefined)
      );
      $<HTMLInputElement>('[data-notify-email]').value = 'pat@example.com';
      await click('[data-action="send"]');

      expect($<HTMLInputElement>('[data-notify-email]').value).toBe(
        'pat@example.com'
      );
      expect(showNotification).toHaveBeenCalledWith(
        'Too many requests.',
        'error'
      );
    });

    it('labels a lowered quantity on the card instead of a toast', async () => {
      handlers['/api/cart-inventory'] = () =>
        jsonResponse({ success: true, inventory: { VAR1: 2 } });
      await load([item({ quantity: 3 })]);

      expect(rows()[0].textContent).toContain('Qty 3 to 2');
      expect(showNotification).not.toHaveBeenCalled();
    });

    it('labels a price that dropped since the line was added', async () => {
      await load([item({ priceDropped: true })]);
      expect(rows()[0].textContent).toContain('Price drop');
    });

    it('Remove leaves an Undo row where the line was, for six seconds', async () => {
      await load(two());
      vi.useFakeTimers();
      $<HTMLButtonElement>('[data-action="remove"]').click();
      await vi.advanceTimersByTimeAsync(0);

      expect(rows()[0].hasAttribute('data-undo-row')).toBe(true);
      expect(rows()[0].textContent).toContain('Removed Deck 8.0');

      await vi.advanceTimersByTimeAsync(6000);
      expect(document.querySelector('[data-undo-row]')).toBeNull();
      expect(rows()).toHaveLength(1);
    });

    it('Undo puts the line back where it was', async () => {
      await load(two());
      await click('[data-action="remove"]');
      await click('[data-action="undo"]');

      expect(cart.moveItem).toHaveBeenCalledWith('ITEM1:VAR1', 0);
      expect(rows()[0].textContent).toContain('Deck 8.0');
    });

    it('waits for the Undo row before saying the cart is empty', async () => {
      await load([item()]);
      vi.useFakeTimers();
      $<HTMLButtonElement>('[data-action="remove"]').click();
      await vi.advanceTimersByTimeAsync(0);
      expect(hidden('empty-cart')).toBe(true);

      await vi.advanceTimersByTimeAsync(6000);
      expect(hidden('empty-cart')).toBe(false);
      expect(hidden('cart-content')).toBe(true);
    });

    describe('the items row on a small screen', () => {
      it('says how many, how much, and View or edit', async () => {
        await load([item({ quantity: 2 })]);
        expect(text('items-count')).toBe('2 items');
        expect(text('cart-title-count')).toBe('2 items');
        expect(text('items-sum')).toBe('$120.00');
        expect(summary()).toBe('View or edit');
      });

      it('says what is left out and what else changed', async () => {
        handlers['/api/cart-inventory'] = () =>
          jsonResponse({ success: true, inventory: { VAR2: 0 } });
        await load([item({ priceDropped: true }), two()[1]]);

        expect(text('items-count')).toBe('1 item');
        expect(summary()).toBe('1 out of stock, left out · 1 other change');
      });

      it('counts changes when nothing is left out', async () => {
        await load([item({ priceDropped: true })]);
        expect(summary()).toBe('1 change · View');
      });

      it('opens and closes the list', async () => {
        await load();
        const panel = byId('items-panel');

        await click('#items-toggle');
        expect(panel.classList.contains('max-lg:hidden')).toBe(false);
        expect(byId('items-toggle').getAttribute('aria-expanded')).toBe('true');
        expect(summary()).toBe('Hide items');

        await click('#items-toggle');
        expect(panel.classList.contains('max-lg:hidden')).toBe(true);
        expect(summary()).toBe('View or edit');
      });

      it('Done closes it and goes to delivery', async () => {
        await load();
        const scroll = vi.fn();
        byId('delivery-heading').scrollIntoView = scroll;
        await click('#items-toggle');
        await click('#items-done');

        expect(byId('items-panel').classList.contains('max-lg:hidden')).toBe(
          true
        );
        expect(scroll).toHaveBeenCalled();
      });
    });

    describe('Continue to Payment', () => {
      const press = () => click('#checkout-button');
      const marked = () =>
        [
          ...document.querySelectorAll(
            '[data-missing] input, [data-missing] select'
          ),
        ].map((el) => el.id);

      it('can be pressed before anything is filled in', async () => {
        chooseFulfillment('pickup');
        await load();
        expect(byId<HTMLButtonElement>('checkout-button').disabled).toBe(false);
      });

      it('marks what is missing, says what to add and focuses it', async () => {
        chooseFulfillment('pickup');
        await load();
        await press();

        expect(marked()).toEqual([
          'pickup-name',
          'pickup-email',
          'pickup-phone',
        ]);
        expect(text('checkout-hint')).toBe('Add your full name to continue.');
        expect(document.activeElement?.id).toBe('pickup-name');
        expect(calls('/api/create-checkout')).toHaveLength(0);
      });

      it('keeps up with the typing after that', async () => {
        chooseFulfillment('pickup');
        await load();
        await press();
        const name = byId<HTMLInputElement>('pickup-name');
        name.value = 'Pat';
        name.dispatchEvent(new Event('input', { bubbles: true }));

        expect(marked()).toEqual(['pickup-email', 'pickup-phone']);
        expect(text('checkout-hint')).toBe('Add your email to continue.');
      });
    });

    describe('delivery in the summary', () => {
      it('says how far off free shipping is and prices the tab', async () => {
        chooseFulfillment('shipping');
        await load([item({ price: 40 })]);

        expect(hidden('free-shipping')).toBe(false);
        expect(text('free-shipping-text')).toBe('Add $35.00 for free shipping');
        expect($('[data-shipping-cost-label]').textContent).toBe('$5.99');
        expect(text('shipping-label')).toBe('Shipping');
        expect(text('subtotal-label')).toBe('Subtotal (1 item)');
      });

      it('says shipping is free from $75', async () => {
        chooseFulfillment('shipping');
        await load([item({ price: 80 })]);

        expect(text('free-shipping-text')).toBe('✓ You have free shipping');
        expect($('[data-shipping-cost-label]').textContent).toBe('Free');
      });

      it('has no shipping talk for pick up', async () => {
        chooseFulfillment('pickup');
        await load([item({ price: 40 })]);

        expect(hidden('free-shipping')).toBe(true);
        expect(text('shipping-label')).toBe('Store pick up');
      });

      it('recalculates when the choice changes', async () => {
        chooseFulfillment('shipping');
        await load();
        fetchMock.mockClear();
        chooseFulfillment('pickup');
        document.dispatchEvent(new CustomEvent('cart:fulfillment'));
        await flush();

        expect(bodyOf(calls('/api/calculate-cart')[0]).fulfillmentMethod).toBe(
          'pickup'
        );
      });
    });
  });
});
