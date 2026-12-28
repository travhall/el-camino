/**
 * Characterization tests for mini-cart-client (plan 225).
 *
 * The module exports nothing: importing it registers an `astro:page-load`
 * listener, and everything else happens through DOM events. So each test does
 * `vi.resetModules()` + a dynamic import (the module keeps singleton state:
 * undo timer, pending undo item, inventory), mounts fixture markup, and
 * dispatches `astro:page-load` / `openMiniCart` / `cartUpdated` like the page
 * does. `@/lib/cart` is replaced by a small in-memory fake and fetch is
 * stubbed.
 *
 * Listeners the module puts on `document` and `window` outlive the test that
 * imported it, so they are recorded and removed in afterEach; otherwise the
 * next test would also run every earlier module instance.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { CartItem } from '@/lib/cart/types';
import { createVariantSlug } from '@/lib/square/slugUtils';

const { fakeCart, showNotification } = vi.hoisted(() => {
  type Item = {
    id: string;
    variationId: string;
    price: number;
    quantity: number;
    saleInfo?: { salePrice: number };
  };
  const state = { items: [] as Item[] };
  const key = (i: Item) => `${i.id}:${i.variationId}`;
  const line = (i: Item) => (i.saleInfo?.salePrice ?? i.price) * i.quantity;
  const cart = {
    state,
    getItems: vi.fn(() => state.items),
    getTotal: vi.fn(() => state.items.reduce((s, i) => s + line(i), 0)),
    getItemCount: vi.fn(() => state.items.reduce((s, i) => s + i.quantity, 0)),
    updateQuantity: vi.fn(async (k: string, qty: number) => {
      const it = state.items.find((i) => key(i) === k);
      if (it) it.quantity = qty;
      return { success: true } as { success: boolean; message?: string };
    }),
    removeItem: vi.fn((k: string) => {
      state.items = state.items.filter((i) => key(i) !== k);
    }),
    moveItem: vi.fn((k: string, index: number) => {
      const from = state.items.findIndex((i) => key(i) === k);
      if (from >= 0) {
        state.items.splice(index, 0, ...state.items.splice(from, 1));
      }
    }),
    addItem: vi.fn(async (item: Item) => {
      state.items.push(item);
      return { success: true } as { success: boolean; message?: string };
    }),
  };
  return { fakeCart: cart, showNotification: vi.fn() };
});

vi.mock('@/lib/cart', () => ({ cart: fakeCart }));
vi.mock('@/lib/events', () => ({ showNotification }));

const SHIP_THRESHOLD = 75;

const deck = {
  id: 'deck',
  variationId: 'v-deck',
  catalogObjectId: 'c-deck',
  title: 'Cool Deck',
  price: 60,
  quantity: 1,
  variationName: '8.25',
  image: 'https://items-images-sandbox.s3.amazonaws.com/deck.jpg',
  unit: '',
} as CartItem;

const tee = {
  id: 'tee',
  variationId: 'v-tee',
  catalogObjectId: 'c-tee',
  title: 'Plain Tee',
  price: 25,
  quantity: 2,
  variationName: 'Black, M',
  image: '/local/tee.png',
  unit: '',
} as CartItem;

const setItems = (...items: CartItem[]) => {
  fakeCart.state.items = items as unknown as typeof fakeCart.state.items;
};

function mountDom(): void {
  document.body.innerHTML = `
    <button id="trigger">open</button>
    <div id="mini-cart-overlay" class="hidden opacity-0"></div>
    <aside id="mini-cart-panel" class="translate-x-full">
      <button id="close-mini-cart">close</button>
      <div id="mini-cart-loading"></div>
      <div id="mini-cart-empty" class="hidden"></div>
      <div id="mini-cart-items" class="hidden"><div id="items-list"></div></div>
      <div id="mini-cart-footer" class="hidden">
        <span id="mini-cart-total"></span>
        <button id="mini-cart-checkout">checkout</button>
      </div>
      <button id="continue-shopping">keep</button>
      <span id="mini-cart-count"></span>
      <div id="mini-cart-shipping-tracker" class="hidden">
        <span id="mini-cart-shipping-remaining"></span>
        <div id="mini-cart-shipping-progress"></div>
      </div>
      <div id="mini-cart-shipping-earned" class="hidden"></div>
    </aside>`;
}

type Listener = [EventTarget, string, EventListenerOrEventListenerObject];
let registered: Listener[] = [];
let fetchMock: ReturnType<typeof vi.fn>;

function stubInventory(
  inventory: Record<string, number> | 'fail' = {},
  unknown: string[] = []
) {
  fetchMock = vi.fn(async () => {
    if (inventory === 'fail') throw new Error('network down');
    return { ok: true, json: async () => ({ inventory, unknown }) };
  });
  vi.stubGlobal('fetch', fetchMock);
}

async function boot(): Promise<void> {
  vi.resetModules();
  await import('../mini-cart-client');
  document.dispatchEvent(new Event('astro:page-load'));
}

async function openCart(): Promise<void> {
  window.dispatchEvent(new Event('openMiniCart'));
  await vi.advanceTimersByTimeAsync(0);
}

const $ = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T;
const hidden = (id: string) => $(id).classList.contains('hidden');
const click = async (el: Element) => {
  el.dispatchEvent(
    new MouseEvent('click', { bubbles: true, cancelable: true })
  );
  await vi.advanceTimersByTimeAsync(0);
};
const rowButton = (action: string, itemKey: string) =>
  document.querySelector<HTMLButtonElement>(
    `button[data-action="${action}"][data-item-key="${itemKey}"]`
  )!;

const row = (itemKey: string) =>
  document.querySelector<HTMLElement>(
    `#items-list [data-cart-row][data-item-key="${itemKey}"]`
  )!;
const undoRow = () =>
  document.querySelector<HTMLElement>('#items-list [data-undo-row]');
const undo = () => click(undoRow()!.querySelector('button')!);

beforeEach(() => {
  vi.useFakeTimers();
  mountDom();
  fakeCart.state.items = [];
  vi.clearAllMocks();
  stubInventory();
  registered = [];
  for (const target of [document, window] as EventTarget[]) {
    const original = target.addEventListener.bind(target);
    vi.spyOn(target, 'addEventListener').mockImplementation(((
      type: string,
      fn: EventListenerOrEventListenerObject,
      opts?: boolean | AddEventListenerOptions
    ) => {
      registered.push([target, type, fn]);
      return original(type, fn, opts);
    }) as typeof target.addEventListener);
  }
});

afterEach(() => {
  vi.restoreAllMocks();
  for (const [target, type, fn] of registered)
    target.removeEventListener(type, fn);
  vi.unstubAllGlobals();
  vi.useRealTimers();
  document.body.style.overflow = '';
});

describe('rendering', () => {
  it('shows the empty state and hides the footer for an empty cart', async () => {
    await boot();
    await openCart();

    expect(hidden('mini-cart-empty')).toBe(false);
    expect(hidden('mini-cart-items')).toBe(true);
    expect(hidden('mini-cart-footer')).toBe(true);
    expect(hidden('mini-cart-loading')).toBe(true);
    expect($('mini-cart-count').textContent).toBe('0');
    // No inventory request for an empty cart
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('renders each item with count, formatted total and per-item price', async () => {
    setItems({ ...deck }, { ...tee });
    await boot();
    await openCart();

    expect($('mini-cart-count').textContent).toBe('3');
    expect($('mini-cart-total').textContent).toBe('$110.00');
    const list = $('items-list');
    expect(
      list.querySelectorAll('[data-item-key="deck:v-deck"]').length
    ).toBeGreaterThan(0);
    expect(list.textContent).toContain('Cool Deck');
    expect(list.textContent).toContain('8.25');
    // One of something needs no unit price beside its total
    expect(list.textContent).not.toContain('$60.00 each');
    // 2 x $25
    expect(list.textContent).toContain('$25.00 each');
    expect(list.textContent).toContain('$50.00');
    expect(hidden('mini-cart-footer')).toBe(false);
    expect(hidden('mini-cart-empty')).toBe(true);
  });

  it('escapes HTML in titles and variation names (nothing is injected as an element)', async () => {
    setItems({
      ...deck,
      title: '<img src=x onerror=alert(1)>',
      variationName: '"><script>alert(2)</script>',
    });
    await boot();
    await openCart();

    const list = $('items-list');
    // The only <img> is the real product image, and no script element exists
    expect(list.querySelectorAll('img')).toHaveLength(1);
    expect(list.querySelector('img[src="x"]')).toBeNull();
    expect(list.querySelector('script')).toBeNull();
    expect(list.querySelector('[onerror]')).toBeNull();
    // The hostile text is shown literally
    expect(list.textContent).toContain('<img src=x onerror=alert(1)>');
    expect(list.textContent).toContain('"><script>alert(2)</script>');
  });

  it('shows the sale price, struck-through original and discount label', async () => {
    setItems({
      ...deck,
      saleInfo: { salePrice: 40, originalPrice: 60, discountPercent: 33 },
    } as CartItem);
    await boot();
    await openCart();

    const text = $('items-list').textContent!;
    expect(text).toContain('33% Off');
    expect($('items-list').querySelector('.line-through')!.textContent).toBe(
      '$60.00'
    );
    expect(text).toContain('$40.00');
    expect($('mini-cart-total').textContent).toBe('$40.00');
  });

  it('derives the discount label when the sale has no percent', async () => {
    setItems({
      ...deck,
      saleInfo: { salePrice: 30, originalPrice: 60 },
    } as CartItem);
    await boot();
    await openCart();

    expect($('items-list').textContent).toContain('50% Off');
  });

  it('shows a placeholder icon instead of an image when the item has none', async () => {
    setItems({ ...deck, image: '' });
    await boot();
    await openCart();

    expect($('items-list').querySelector('img[data-cart-image]')).toBeNull();
    expect($('items-list').querySelector('img')!.getAttribute('src')).toMatch(
      /^data:/
    );
  });
});

describe('free-shipping tracker', () => {
  it('shows what is left and the progress when under the threshold', async () => {
    setItems({ ...tee, quantity: 1 }); // $25
    await boot();
    await openCart();

    expect(hidden('mini-cart-shipping-tracker')).toBe(false);
    expect(hidden('mini-cart-shipping-earned')).toBe(true);
    expect($('mini-cart-shipping-remaining').textContent).toBe('$50.00');
    expect($('mini-cart-shipping-progress').style.width).toBe(
      `${(25 / SHIP_THRESHOLD) * 100}%`
    );
  });

  it('flips to "earned" at exactly the threshold', async () => {
    setItems({ ...deck, price: 75 });
    await boot();
    await openCart();

    expect(hidden('mini-cart-shipping-tracker')).toBe(true);
    expect(hidden('mini-cart-shipping-earned')).toBe(false);
  });

  it('is still "remaining" one cent under', async () => {
    setItems({ ...deck, price: 74.99 });
    await boot();
    await openCart();

    expect(hidden('mini-cart-shipping-tracker')).toBe(false);
    expect($('mini-cart-shipping-remaining').textContent).toBe('$0.01');
  });
});

describe('images', () => {
  it('routes external images through the image CDN at 280x280 and leaves local ones alone', async () => {
    setItems({ ...deck }, { ...tee });
    await boot();
    await openCart();

    const imgs = $('items-list').querySelectorAll<HTMLImageElement>(
      'img[data-cart-image]'
    );
    const srcs = Array.from(imgs).map((i) => i.getAttribute('src')!);
    const cdn = srcs.find((s) => s.startsWith('/.netlify/images'))!;
    const params = new URLSearchParams(cdn.split('?')[1]);
    expect(params.get('url')).toBe(deck.image);
    expect(params.get('w')).toBe('280');
    expect(params.get('h')).toBe('280');
    expect(params.get('fit')).toBe('cover');
    expect(srcs).toContain('/local/tee.png');
  });

  it('removes the placeholder and fades the image in on load', async () => {
    setItems({ ...deck });
    await boot();
    await openCart();

    const img = $('items-list').querySelector<HTMLImageElement>(
      'img[data-cart-image]'
    )!;
    expect(
      document.getElementById('mini-cart-placeholder-deck:v-deck')
    ).not.toBe(null);
    img.dispatchEvent(new Event('load'));

    expect(img.style.opacity).toBe('1');
    expect(document.getElementById('mini-cart-placeholder-deck:v-deck')).toBe(
      null
    );
  });

  it('falls back to the logo and removes the placeholder on error', async () => {
    setItems({ ...deck });
    await boot();
    await openCart();

    const img = $('items-list').querySelector<HTMLImageElement>(
      'img[data-cart-image]'
    )!;
    img.dispatchEvent(new Event('error'));

    expect(img.getAttribute('src')).toMatch(/^data:/);
    expect(img.style.opacity).toBe('1');
    expect(document.getElementById('mini-cart-placeholder-deck:v-deck')).toBe(
      null
    );
  });
});

describe('inventory limits', () => {
  it('asks the inventory endpoint for the cart variations once per display', async () => {
    setItems({ ...deck }, { ...tee });
    await boot();
    await openCart();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/cart-inventory');
    expect(JSON.parse(init.body)).toEqual({
      variationIds: ['v-deck', 'v-tee'],
    });
  });

  it('disables "increase" when the quantity has reached stock', async () => {
    stubInventory({ 'v-tee': 2 });
    setItems({ ...tee }); // quantity 2
    await boot();
    await openCart();

    expect(rowButton('increase', 'tee:v-tee').disabled).toBe(true);
    expect(rowButton('decrease', 'tee:v-tee').disabled).toBe(false);
  });

  it('disables "decrease" at quantity 1', async () => {
    setItems({ ...deck });
    await boot();
    await openCart();

    expect(rowButton('decrease', 'deck:v-deck').disabled).toBe(true);
  });

  it('still renders when the inventory request fails', async () => {
    stubInventory('fail');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    setItems({ ...deck });
    await boot();
    await openCart();

    expect($('items-list').textContent).toContain('Cool Deck');
    expect(warn).toHaveBeenCalled();
  });
});

describe('what the drawer says about a line', () => {
  const open = async (...items: CartItem[]) => {
    setItems(...items);
    await boot();
    await openCart();
  };

  it('keeps a sold-out item as an unavailable card that can only be removed', async () => {
    stubInventory({ 'v-deck': 0 });
    await open({ ...deck }, { ...tee });

    const card = row('deck:v-deck');
    expect(card.hasAttribute('data-unavailable')).toBe(true);
    expect(card.textContent).toContain('Out of Stock');
    expect(card.textContent).toContain('Not included in subtotal');
    expect(card.textContent).not.toContain('$60.00');
    expect(
      Array.from(card.querySelectorAll('button'), (b) => b.dataset.action)
    ).toEqual(['remove']);
    // Only the tees are counted, towards the total and free shipping
    expect($('mini-cart-total').textContent).toBe('$50.00');
    expect($('mini-cart-shipping-remaining').textContent).toBe('$25.00');
    expect($<HTMLButtonElement>('mini-cart-checkout').disabled).toBe(false);
  });

  it('does not offer checkout when nothing in the cart can be bought', async () => {
    stubInventory({ 'v-deck': 0 });
    await open({ ...deck });

    expect($<HTMLButtonElement>('mini-cart-checkout').disabled).toBe(true);
  });

  it('does not call an item sold out when its stock could not be checked', async () => {
    stubInventory({ 'v-deck': 0 }, ['v-deck']);
    await open({ ...deck });

    expect(row('deck:v-deck').hasAttribute('data-unavailable')).toBe(false);
    expect(rowButton('increase', 'deck:v-deck').disabled).toBe(false);
  });

  it('never counts a gift card as sold out, or repeats its amount as a choice', async () => {
    stubInventory({ 'v-deck': 0 });
    await open({ ...deck, isGiftCard: true, variationName: '$60' });

    expect(row('deck:v-deck').hasAttribute('data-unavailable')).toBe(false);
    expect(rowButton('increase', 'deck:v-deck').disabled).toBe(false);
    expect(row('deck:v-deck').textContent).not.toMatch(/\$60(?!\.00)/);
  });

  it('lowers a quantity the shop can no longer fill, and says so once', async () => {
    stubInventory({ 'v-deck': 1 });
    await open({ ...deck, quantity: 2 });

    expect(fakeCart.updateQuantity).toHaveBeenCalledWith('deck:v-deck', 1);
    expect(row('deck:v-deck').querySelector('[data-qty]')!.textContent).toBe(
      '1'
    );
    expect($('mini-cart-total').textContent).toBe('$60.00');
    expect(showNotification).toHaveBeenCalledTimes(1);
    expect(showNotification).toHaveBeenCalledWith(
      'Only 1 of Cool Deck left, so we updated your cart.',
      'warning',
      6000
    );
  });

  it('leaves the cart alone while the drawer is shut', async () => {
    stubInventory({ 'v-deck': 1 });
    setItems({ ...deck, quantity: 2 });
    await boot();

    window.dispatchEvent(new Event('cartUpdated'));
    await vi.advanceTimersByTimeAsync(0);

    expect(fakeCart.updateQuantity).not.toHaveBeenCalled();
    expect(showNotification).not.toHaveBeenCalled();
  });

  it('adds no stock labels to a line that is merely running low', async () => {
    stubInventory({ 'v-deck': 1 });
    await open({ ...deck });

    expect(row('deck:v-deck').textContent).not.toMatch(/left|Last one/);
  });

  it.each([
    ['pair', 1, 'pair'],
    ['pair', 2, '$60.00 pair'],
    ['', 2, '$60.00 each'],
  ])('prices %s x %i by its unit', async (unit, quantity, text) => {
    await open({ ...deck, unit, quantity });

    expect(row('deck:v-deck').textContent).toContain(text);
  });

  it('shows the brand when the cart knows it', async () => {
    await open({ ...deck, brand: 'Baker' }, { ...tee });

    expect(row('deck:v-deck').textContent).toContain('Baker');
  });

  it('links to the choice that is in the cart', async () => {
    await open({ ...tee }, { ...deck, variationName: '' });

    const href = (key: string) =>
      row(key).querySelector('a.product-link')!.getAttribute('href');
    expect(href('tee:v-tee')).toBe(
      `/product/plain-tee?variant=${createVariantSlug('Black, M')}`
    );
    expect(href('deck:v-deck')).toBe('/product/cool-deck');
  });
});

describe('quantity controls', () => {
  it('"increase" updates the cart and the displayed quantity, count and total in place', async () => {
    setItems({ ...deck });
    await boot();
    await openCart();

    await click(rowButton('increase', 'deck:v-deck'));

    expect(fakeCart.updateQuantity).toHaveBeenCalledWith('deck:v-deck', 2);
    expect($('mini-cart-count').textContent).toBe('2');
    expect($('mini-cart-total').textContent).toBe('$120.00');
    expect($('items-list').querySelector('[data-qty]')!.textContent).toBe('2');
    expect(rowButton('decrease', 'deck:v-deck').disabled).toBe(false);
  });

  it('refuses to go past stock and says how many are available', async () => {
    stubInventory({ 'v-deck': 1 });
    setItems({ ...deck });
    await boot();
    await openCart();

    // The button renders disabled; enable it as a stale render could leave it
    const inc = rowButton('increase', 'deck:v-deck');
    inc.disabled = false;
    await click(inc);

    expect(fakeCart.updateQuantity).not.toHaveBeenCalled();
    expect(showNotification).toHaveBeenCalledWith('Only 1 available', 'error');
  });

  it('"decrease" above 1 lowers the quantity', async () => {
    setItems({ ...tee }); // 2
    await boot();
    await openCart();

    await click(rowButton('decrease', 'tee:v-tee'));

    expect(fakeCart.updateQuantity).toHaveBeenCalledWith('tee:v-tee', 1);
    expect(fakeCart.removeItem).not.toHaveBeenCalled();
    expect($('mini-cart-count').textContent).toBe('1');
  });

  it('"remove" puts an undo row where the item was, and focuses its button', async () => {
    setItems({ ...deck }, { ...tee });
    await boot();
    await openCart();

    await click(rowButton('remove', 'deck:v-deck'));

    expect(fakeCart.removeItem).toHaveBeenCalledWith('deck:v-deck');
    expect(row('deck:v-deck')).toBeNull();
    expect($('items-list').firstElementChild).toBe(undoRow());
    expect(undoRow()!.textContent).toContain('Removed Cool Deck');
    expect(document.activeElement).toBe(undoRow()!.querySelector('button'));
  });

  it('keeps the keyboard where it was when the cart redraws itself', async () => {
    setItems({ ...deck }, { ...tee });
    await boot();
    await openCart();
    await click(rowButton('remove', 'deck:v-deck'));

    // The cart announces its own change a moment later, which redraws
    window.dispatchEvent(new Event('cartUpdated'));
    await vi.advanceTimersByTimeAsync(0);

    expect(document.activeElement).toBe(undoRow()!.querySelector('button'));
  });

  it('removing the last item shows the empty cart under the undo row', async () => {
    setItems({ ...deck });
    await boot();
    await openCart();

    await click(rowButton('remove', 'deck:v-deck'));

    // The empty cart shows under the offer, not only once it runs out
    expect(undoRow()).not.toBeNull();
    expect(hidden('mini-cart-empty')).toBe(false);
    expect(hidden('mini-cart-footer')).toBe(true);

    await vi.advanceTimersByTimeAsync(6000);

    expect(undoRow()).toBeNull();
    expect(hidden('mini-cart-empty')).toBe(false);
  });

  it('a click that is not on a control does nothing', async () => {
    setItems({ ...deck });
    await boot();
    await openCart();

    await click($('items-list'));

    expect(fakeCart.updateQuantity).not.toHaveBeenCalled();
    expect(fakeCart.removeItem).not.toHaveBeenCalled();
  });

  it('reports an error if the cart throws', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    setItems({ ...deck, quantity: 3 });
    await boot();
    await openCart();
    fakeCart.updateQuantity.mockRejectedValueOnce(new Error('boom'));

    await click(rowButton('decrease', 'deck:v-deck'));

    expect(showNotification).toHaveBeenCalledWith(
      'Error updating cart',
      'error'
    );
  });

  it('clicking a product link closes the cart without cancelling navigation', async () => {
    setItems({ ...deck });
    await boot();
    await openCart();
    $('mini-cart-panel').classList.remove('translate-x-full');
    const link =
      $('items-list').querySelector<HTMLAnchorElement>('a.product-link')!;
    expect(link.getAttribute('href')).toBe('/product/cool-deck?variant=825');

    const ev = new MouseEvent('click', { bubbles: true, cancelable: true });
    link.dispatchEvent(ev);

    expect(ev.defaultPrevented).toBe(false);
    expect($('mini-cart-overlay').classList.contains('opacity-0')).toBe(true);
    expect($('mini-cart-panel').hasAttribute('inert')).toBe(true);
  });
});

describe('undo', () => {
  async function removeDeck() {
    setItems({ ...deck }, { ...tee });
    await boot();
    await openCart();
    await click(rowButton('remove', 'deck:v-deck'));
  }

  it('restores the removed item and says so', async () => {
    await removeDeck();

    await undo();

    expect(fakeCart.addItem).toHaveBeenCalledTimes(1);
    expect(fakeCart.addItem.mock.calls[0][0]).toMatchObject({
      id: 'deck',
      quantity: 1,
    });
    expect(showNotification).toHaveBeenCalledWith(
      '"Cool Deck" restored',
      'success'
    );
    // Back where it was, not at the end
    expect($('items-list').firstElementChild).toBe(row('deck:v-deck'));
    expect(undoRow()).toBeNull();
  });

  it('is not offered for a sold-out item, which could not be added back', async () => {
    stubInventory({ 'v-deck': 0 });
    await removeDeck();

    expect(row('deck:v-deck')).toBeNull();
    expect(undoRow()).toBeNull();
  });

  it('restores the exact snapshot quantity when the item was re-added meanwhile', async () => {
    setItems({ ...deck, quantity: 3 }, { ...tee });
    await boot();
    await openCart();
    await click(rowButton('remove', 'deck:v-deck'));
    fakeCart.state.items.push({ ...deck, quantity: 1 } as never);

    await undo();

    expect(fakeCart.addItem).not.toHaveBeenCalled();
    expect(fakeCart.updateQuantity).toHaveBeenCalledWith('deck:v-deck', 3);
  });

  it('surfaces the cart message when restoring fails', async () => {
    await removeDeck();
    fakeCart.addItem.mockResolvedValueOnce({
      success: false,
      message: 'Out of stock',
    });

    await undo();

    expect(showNotification).toHaveBeenCalledWith('Out of stock', 'error');
  });

  it('reports a generic error when restoring throws', async () => {
    await removeDeck();
    fakeCart.addItem.mockRejectedValueOnce(new Error('boom'));

    await undo();

    expect(showNotification).toHaveBeenCalledWith(
      'Could not restore item',
      'error'
    );
  });

  it('shows the time left on a strip that does not restart on a redraw', async () => {
    const strip = { currentTime: 0 };
    const animate = vi.fn(() => strip);
    Object.defineProperty(HTMLElement.prototype, 'animate', {
      configurable: true,
      value: animate,
    });
    await removeDeck();

    expect(undoRow()!.querySelector('[data-undo-timer]')).not.toBeNull();
    expect(animate).toHaveBeenLastCalledWith(
      [{ width: '100%' }, { width: '0%' }],
      { duration: 6000, fill: 'forwards' }
    );
    expect(strip.currentTime).toBe(0);

    await vi.advanceTimersByTimeAsync(2000);
    window.dispatchEvent(new Event('cartUpdated'));
    await vi.advanceTimersByTimeAsync(0);

    expect(strip.currentTime).toBe(2000);
    Reflect.deleteProperty(HTMLElement.prototype, 'animate');
  });

  it('expires after 6 seconds', async () => {
    await removeDeck();

    await vi.advanceTimersByTimeAsync(6000);

    expect(undoRow()).toBeNull();
  });

  it('a second removal replaces the first undo target and restarts the timer', async () => {
    await removeDeck();
    await vi.advanceTimersByTimeAsync(4000);
    await click(rowButton('remove', 'tee:v-tee'));
    await vi.advanceTimersByTimeAsync(4000); // 8s since first, 4s since second

    expect(undoRow()!.textContent).toContain('Removed Plain Tee');
  });
});

describe('opening and closing', () => {
  it('opening reveals the panel, locks scroll, focuses close and loads the cart', async () => {
    setItems({ ...deck });
    await boot();
    $('trigger').focus();

    await openCart();
    await vi.advanceTimersByTimeAsync(20);

    expect(hidden('mini-cart-overlay')).toBe(false);
    expect($('mini-cart-overlay').classList.contains('opacity-0')).toBe(false);
    expect($('mini-cart-panel').classList.contains('translate-x-full')).toBe(
      false
    );
    expect($('mini-cart-panel').hasAttribute('inert')).toBe(false);
    expect(document.body.style.overflow).toBe('hidden');
    expect(document.activeElement).toBe($('close-mini-cart'));
    expect($('items-list').textContent).toContain('Cool Deck');
  });

  it('closing hides it after the animation and returns focus to the trigger', async () => {
    await boot();
    $('trigger').focus();
    await openCart();
    await vi.advanceTimersByTimeAsync(20);

    await click($('close-mini-cart'));
    expect($('mini-cart-panel').hasAttribute('inert')).toBe(true);
    expect(document.body.style.overflow).toBe('unset');
    expect(hidden('mini-cart-overlay')).toBe(false);

    await vi.advanceTimersByTimeAsync(300);
    expect(hidden('mini-cart-overlay')).toBe(true);
    expect($('mini-cart-panel').hasAttribute('inert')).toBe(false);
    expect(document.activeElement).toBe($('trigger'));
  });

  it.each([
    ['the overlay', 'mini-cart-overlay'],
    ['"continue shopping"', 'continue-shopping'],
  ])('%s closes the cart', async (_name, id) => {
    setItems({ ...deck });
    await boot();
    await openCart();
    await vi.advanceTimersByTimeAsync(20);

    await click($(id));

    expect($('mini-cart-panel').hasAttribute('inert')).toBe(true);
    expect($('mini-cart-overlay').classList.contains('opacity-0')).toBe(true);
  });

  it('closing dismisses a pending undo row', async () => {
    setItems({ ...deck }, { ...tee });
    await boot();
    await openCart();
    await vi.advanceTimersByTimeAsync(20);
    await click(rowButton('remove', 'deck:v-deck'));

    await click($('close-mini-cart'));
    await vi.advanceTimersByTimeAsync(300);

    expect(undoRow()).toBeNull();
  });

  it('Escape closes an open cart', async () => {
    await boot();
    await openCart();
    await vi.advanceTimersByTimeAsync(20);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

    expect($('mini-cart-panel').hasAttribute('inert')).toBe(true);
  });

  it('Escape does nothing while the cart is closed', async () => {
    await boot();

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

    expect($('mini-cart-panel').hasAttribute('inert')).toBe(false);
    expect(document.body.style.overflow).not.toBe('unset');
  });

  it('Tab from the last control wraps to the first, Shift+Tab from the first to the last', async () => {
    await boot();
    await openCart();
    await vi.advanceTimersByTimeAsync(20);
    const panel = $('mini-cart-panel');
    // happy-dom has no layout, so offsetParent is null; treat everything as visible
    for (const el of Array.from(panel.querySelectorAll<HTMLElement>('*'))) {
      Object.defineProperty(el, 'offsetParent', {
        get: () => panel,
        configurable: true,
      });
    }
    const focusable = Array.from(
      panel.querySelectorAll<HTMLElement>('a[href], button:not([disabled])')
    );
    const first = focusable[0];
    const last = focusable[focusable.length - 1];

    last.focus();
    const tab = new KeyboardEvent('keydown', { key: 'Tab', cancelable: true });
    document.dispatchEvent(tab);
    expect(tab.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(first);

    first.focus();
    const shiftTab = new KeyboardEvent('keydown', {
      key: 'Tab',
      shiftKey: true,
      cancelable: true,
    });
    document.dispatchEvent(shiftTab);
    expect(shiftTab.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(last);
  });
});

describe('checkout button', () => {
  it('tells the shopper the cart is empty instead of navigating', async () => {
    await boot();

    await click($('mini-cart-checkout'));

    expect(showNotification).toHaveBeenCalledWith(
      'Your cart is empty',
      'error'
    );
  });

  it('with items, does not complain', async () => {
    setItems({ ...deck });
    await boot();

    // Navigation itself (window.location.href = '/cart') is not observable in
    // happy-dom; the empty-cart guard above is the logic under test.
    await click($('mini-cart-checkout'));

    expect(showNotification).not.toHaveBeenCalled();
  });
});

describe('lifecycle across navigations', () => {
  it('re-initializing on astro:page-load does not stack handlers on window', async () => {
    setItems({ ...deck });
    await boot();
    document.dispatchEvent(new Event('astro:page-load'));
    document.dispatchEvent(new Event('astro:page-load'));
    fetchMock.mockClear();

    window.dispatchEvent(new Event('cartUpdated'));
    await vi.advanceTimersByTimeAsync(0);

    // One display refresh, so one inventory request
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('cartUpdated redraws the cart from the current items', async () => {
    setItems({ ...deck });
    await boot();
    await openCart();
    expect($('mini-cart-count').textContent).toBe('1');

    setItems({ ...deck, quantity: 4 });
    window.dispatchEvent(new Event('cartUpdated'));
    await vi.advanceTimersByTimeAsync(0);

    expect($('mini-cart-count').textContent).toBe('4');
  });

  it('a fresh DOM after navigation is wired up again', async () => {
    await boot();
    mountDom(); // the swap replaces the markup
    setItems({ ...deck });

    document.dispatchEvent(new Event('astro:page-load'));
    await openCart();

    expect($('items-list').textContent).toContain('Cool Deck');
  });

  it('logs and does not throw when the cart markup is missing', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    document.body.innerHTML = '<p>no cart here</p>';

    await boot();

    expect(error).toHaveBeenCalledWith('Mini cart elements not found');
  });

  it('logs and recovers when the cart throws while redrawing', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    await boot();
    fakeCart.getItems.mockImplementationOnce(() => {
      throw new Error('boom');
    });

    await openCart();

    expect(error).toHaveBeenCalled();
    expect(hidden('mini-cart-loading')).toBe(true);
    expect(hidden('mini-cart-empty')).toBe(false);
  });
});
