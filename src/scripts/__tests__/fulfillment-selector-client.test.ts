/**
 * The shipping/pickup choice and its fields on the cart page. The cart page
 * script owns the totals, the free-shipping line and checkout; this one tells
 * it the choice changed with a `cart:fulfillment` event.
 *
 * Each test does a fresh `vi.resetModules()` + dynamic import because of the
 * module's `initialized` guard. Its `document` listeners outlive a test, so
 * they are recorded in `beforeEach` and undone in `afterEach`.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const { initFloatSelects } = vi.hoisted(() => ({
  initFloatSelects: vi.fn(),
}));

vi.mock('@/lib/ui/floatFields', () => ({ initFloatSelects }));

type Recorded = {
  target: Window | Document;
  type: string;
  listener: EventListenerOrEventListenerObject;
};
let recorded: Recorded[] = [];

const STORAGE_KEY = 'fulfillment-form';
const changed = vi.fn();

function field(id: string, type = 'text'): string {
  return `<div data-field><input type="${type}" id="${id}" name="${id}" value=""></div>`;
}

const FIXTURE = `
  <div data-component="fulfillment-selector">
    <input type="radio" name="fulfillment" id="fulfillment-shipping" value="shipping">
    <input type="radio" name="fulfillment" id="fulfillment-pickup" value="pickup">
    <button type="button" data-tab="shipping" aria-pressed="false">Ship to Me</button>
    <button type="button" data-tab="pickup" aria-pressed="false">Store Pick Up</button>
    <div data-shipping-form class="hidden">
      ${field('shipping-first-name')}
      ${field('shipping-last-name')}
      ${field('shipping-email', 'email')}
      ${field('shipping-phone', 'tel')}
      ${field('shipping-address')}
      ${field('shipping-address2')}
      ${field('shipping-city')}
      <select id="shipping-state" name="shipping-state">
        <option value=""></option><option value="TX">TX</option><option value="WI">WI</option>
      </select>
      ${field('shipping-zip')}
      <textarea id="shipping-instructions"></textarea>
      <p id="gift-card-shipping-disclaimer" class="hidden">At your own risk</p>
    </div>
    <div data-pickup-form class="hidden">
      ${field('pickup-name')}
      ${field('pickup-email', 'email')}
      ${field('pickup-phone', 'tel')}
      <textarea id="pickup-notes"></textarea>
    </div>
  </div>`;

function setupDom(): void {
  document.body.innerHTML = FIXTURE;
}

async function freshInit() {
  vi.resetModules();
  const mod = await import('../fulfillment-selector-client');
  mod.init();
  return mod;
}

function pageLoad(): void {
  document.dispatchEvent(new Event('astro:page-load'));
}

const $ = <T extends HTMLElement = HTMLElement>(selector: string) =>
  document.querySelector(selector) as T;
const input = (id: string) => document.getElementById(id) as HTMLInputElement;
const stateSelect = () =>
  document.getElementById('shipping-state') as HTMLSelectElement;
const hidden = (selector: string) => $(selector).classList.contains('hidden');
const tab = (method: string) => $(`[data-tab="${method}"]`);
const stored = () => JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? 'null');

function type(
  id: string,
  value: string,
  eventName: 'input' | 'change' = 'input'
) {
  const el = input(id);
  el.value = value;
  el.dispatchEvent(new Event(eventName, { bubbles: true }));
}

describe('fulfillment-selector-client', () => {
  beforeEach(() => {
    recorded = [];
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
            options as boolean | AddEventListenerOptions
          );
        }
      );
    }
    initFloatSelects.mockClear();
    changed.mockClear();
    document.addEventListener('cart:fulfillment', changed);
    sessionStorage.clear();
    setupDom();
  });

  afterEach(() => {
    for (const { target, type, listener } of recorded) {
      target.removeEventListener(type, listener);
    }
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
  });

  describe('init', () => {
    it('is guarded: a second init() registers nothing further', async () => {
      const mod = await freshInit();
      const before = recorded.length;
      mod.init();

      expect(recorded).toHaveLength(before);
    });

    it('does nothing on a page without the selector', async () => {
      document.body.innerHTML = '<p>no checkout here</p>';
      await freshInit();

      expect(() => pageLoad()).not.toThrow();
    });
  });

  describe('the default tab', () => {
    it('opens Ship to Me when nothing was saved', async () => {
      await freshInit();
      pageLoad();

      expect(input('fulfillment-shipping').checked).toBe(true);
      expect(tab('shipping').getAttribute('aria-pressed')).toBe('true');
      expect(tab('pickup').getAttribute('aria-pressed')).toBe('false');
      expect(hidden('[data-shipping-form]')).toBe(false);
      expect(hidden('[data-pickup-form]')).toBe(true);
    });

    it('reports nothing: the cart page reads the choice itself', async () => {
      await freshInit();
      pageLoad();

      expect(changed).not.toHaveBeenCalled();
    });

    it('initialises the floating labels', async () => {
      await freshInit();
      pageLoad();

      expect(initFloatSelects).toHaveBeenCalledWith(
        $('[data-component="fulfillment-selector"]')
      );
    });
  });

  describe('switching tabs', () => {
    it('swaps the form, says the choice changed and remembers it', async () => {
      await freshInit();
      pageLoad();

      tab('pickup').click();

      expect(input('fulfillment-pickup').checked).toBe(true);
      expect(tab('pickup').getAttribute('aria-pressed')).toBe('true');
      expect(tab('shipping').getAttribute('aria-pressed')).toBe('false');
      expect(hidden('[data-pickup-form]')).toBe(false);
      expect(hidden('[data-shipping-form]')).toBe(true);
      expect(changed).toHaveBeenCalledTimes(1);
      expect(stored()).toMatchObject({ _method: 'pickup' });
    });

    it('says nothing when the chosen tab is pressed again', async () => {
      await freshInit();
      pageLoad();

      tab('shipping').click();

      expect(changed).not.toHaveBeenCalled();
    });
  });

  describe('keeping the form as the shopper types', () => {
    it('saves on every input and change', async () => {
      await freshInit();
      pageLoad();

      type('shipping-first-name', 'Test', 'input');
      expect(stored()).toMatchObject({
        _method: 'shipping',
        'shipping-first-name': 'Test',
      });
      type('shipping-last-name', 'Buyer', 'change');
      expect(stored()).toMatchObject({ 'shipping-last-name': 'Buyer' });
    });

    it('only collects the fields of the active form', async () => {
      await freshInit();
      pageLoad();
      input('pickup-name').value = 'Not this one';

      type('shipping-city', 'Austin');

      expect(stored()['pickup-name']).toBeUndefined();
      expect(stored()['shipping-city']).toBe('Austin');
    });
  });

  describe('coming back to the page (restoring the form)', () => {
    const save = (data: Record<string, string>) =>
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(data));

    it('reopens the saved choice with its values', async () => {
      save({
        _method: 'pickup',
        'pickup-name': 'Pat',
        'pickup-email': 'pat@example.com',
      });
      await freshInit();
      pageLoad();

      expect(input('fulfillment-pickup').checked).toBe(true);
      expect(input('pickup-name').value).toBe('Pat');
      expect(input('pickup-email').value).toBe('pat@example.com');
      expect(hidden('[data-pickup-form]')).toBe(false);
    });

    it('restores a shipping save, including the state select', async () => {
      save({
        _method: 'shipping',
        'shipping-city': 'Madison',
        'shipping-state': 'WI',
      });
      await freshInit();
      pageLoad();

      expect(input('shipping-city').value).toBe('Madison');
      expect(stateSelect().value).toBe('WI');
    });

    it('discards a save that cannot be read and opens the default tab', async () => {
      sessionStorage.setItem(STORAGE_KEY, '{not json');
      await freshInit();
      pageLoad();

      expect(sessionStorage.getItem(STORAGE_KEY)).toBeNull();
      expect(input('fulfillment-shipping').checked).toBe(true);
    });

    it('ignores a save with an unknown method', async () => {
      save({ _method: 'drone' });
      await freshInit();
      pageLoad();

      expect(input('fulfillment-shipping').checked).toBe(true);
    });
  });

  describe('phone masking', () => {
    it.each([
      ['', ''],
      ['7', '(7'],
      ['715', '(715'],
      ['7155', '(715) 5'],
      ['715555', '(715) 555'],
      ['7155551234', '(715) 555-1234'],
      ['(715) 555-1234', '(715) 555-1234'],
      ['1 715 555 1234', '(715) 555-1234'],
      ['abc715x', '(715'],
      ['71555512345', '(715) 555-1234'],
    ])('formats %j as %j', async (typed, expected) => {
      await freshInit();
      pageLoad();

      type('shipping-phone', typed);

      expect(input('shipping-phone').value).toBe(expected);
    });

    it('masks on change as well, and on the pickup phone', async () => {
      await freshInit();
      pageLoad();

      type('pickup-phone', '7155551234', 'change');

      expect(input('pickup-phone').value).toBe('(715) 555-1234');
    });
  });

  describe('ZIP code', () => {
    function stubZip(response: {
      ok?: boolean;
      places?: Array<Record<string, string>>;
    }) {
      const fetchMock = vi.fn(() =>
        Promise.resolve({
          ok: response.ok ?? true,
          json: () => Promise.resolve({ places: response.places }),
        })
      );
      vi.stubGlobal('fetch', fetchMock);
      return fetchMock;
    }
    const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
    const blurZip = async () => {
      input('shipping-zip').dispatchEvent(new Event('blur'));
      await flush();
    };

    it('keeps digits only, at most five', async () => {
      await freshInit();
      pageLoad();

      type('shipping-zip', '78-701ab99');

      expect(input('shipping-zip').value).toBe('78701');
    });

    it('does not look anything up until it has five digits', async () => {
      const fetchMock = stubZip({});
      await freshInit();
      pageLoad();
      input('shipping-zip').value = '787';

      await blurZip();

      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('fills an empty city and state from the ZIP and saves', async () => {
      const fetchMock = stubZip({
        places: [{ 'place name': 'Austin', 'state abbreviation': 'TX' }],
      });
      await freshInit();
      pageLoad();
      input('shipping-zip').value = '78701';
      const seen = vi.fn();
      document.body.addEventListener('change', seen);

      await blurZip();
      document.body.removeEventListener('change', seen);

      expect(fetchMock).toHaveBeenCalledWith(
        'https://api.zippopotam.us/us/78701'
      );
      expect(input('shipping-city').value).toBe('Austin');
      expect(stateSelect().value).toBe('TX');
      // the cart page rechecks its hint from the change that bubbles up
      expect(seen).toHaveBeenCalled();
      expect(stored()).toMatchObject({
        'shipping-city': 'Austin',
        'shipping-state': 'TX',
      });
    });

    it('never overwrites a city or state the shopper already chose', async () => {
      stubZip({
        places: [{ 'place name': 'Austin', 'state abbreviation': 'TX' }],
      });
      await freshInit();
      pageLoad();
      input('shipping-zip').value = '78701';
      input('shipping-city').value = 'Madison';
      stateSelect().value = 'WI';

      await blurZip();

      expect(input('shipping-city').value).toBe('Madison');
      expect(stateSelect().value).toBe('WI');
    });

    it.each([
      ['an error response', { ok: false }],
      ['a response with no places', { places: [] }],
      ['a response with no place list', {}],
    ])('stays silent on %s', async (_name, response) => {
      stubZip(response);
      await freshInit();
      pageLoad();
      input('shipping-zip').value = '78701';

      await blurZip();

      expect(input('shipping-city').value).toBe('');
    });

    it('stays silent when the lookup fails', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(() => Promise.reject(new Error('offline')))
      );
      await freshInit();
      pageLoad();
      input('shipping-zip').value = '78701';

      await expect(blurZip()).resolves.toBeUndefined();

      expect(input('shipping-city').value).toBe('');
    });
  });

  describe('gift cards (cart:giftcard)', () => {
    const giftCard = (hasGiftCard: boolean) =>
      document.dispatchEvent(
        new CustomEvent('cart:giftcard', { detail: { hasGiftCard } })
      );

    it('shows the shipping disclaimer only while the cart has a gift card', async () => {
      await freshInit();
      pageLoad();

      giftCard(true);
      expect(hidden('#gift-card-shipping-disclaimer')).toBe(false);

      giftCard(false);
      expect(hidden('#gift-card-shipping-disclaimer')).toBe(true);
    });
  });

  describe('lifecycle', () => {
    it('a page-load after a swap sets up the new page', async () => {
      await freshInit();
      pageLoad();

      setupDom();
      pageLoad();

      expect(input('fulfillment-shipping').checked).toBe(true);
      tab('pickup').click();
      expect(input('fulfillment-pickup').checked).toBe(true);
    });
  });
});
