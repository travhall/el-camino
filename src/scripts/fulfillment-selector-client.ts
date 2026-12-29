// The shipping/pickup choice and its fields on the cart page. The totals, the
// free-shipping line and checkout belong to cart-page-client, which is told the
// choice changed with a `cart:fulfillment` event.
import { initFloatSelects } from '@/lib/ui/floatFields';
import type { FulfillmentMethod } from '@/lib/cart/checkoutForm';

type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

const STORAGE_KEY = 'fulfillment-form';
const FIELDS = 'input, select, textarea';

function maskPhone(value: string): string {
  let d = value.replace(/\D/g, '').slice(0, 11);
  if (d.length === 11 && d.startsWith('1')) d = d.slice(1);
  d = d.slice(0, 10);
  if (d.length <= 3) return d.length ? `(${d}` : '';
  if (d.length <= 6) return `(${d.slice(0, 3)}) ${d.slice(3)}`;
  return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
}

function initFulfillmentSelector() {
  const selector = document.querySelector<HTMLElement>(
    '[data-component="fulfillment-selector"]'
  );
  if (!selector) return;

  const find = <T extends HTMLElement = HTMLElement>(query: string) =>
    selector.querySelector<T>(query);
  const radio = (method: FulfillmentMethod) =>
    find<HTMLInputElement>(`#fulfillment-${method}`);
  const form = (method: FulfillmentMethod) => find(`[data-${method}-form]`);
  const tabs = selector.querySelectorAll<HTMLButtonElement>('[data-tab]');
  const chosen = () =>
    (['shipping', 'pickup'] as const).find((method) => radio(method)?.checked);

  function show(method: FulfillmentMethod) {
    const input = radio(method);
    if (input) input.checked = true;
    tabs.forEach((tab) => {
      tab.setAttribute('aria-pressed', String(tab.dataset.tab === method));
    });
    form('shipping')?.classList.toggle('hidden', method !== 'shipping');
    form('pickup')?.classList.toggle('hidden', method !== 'pickup');
  }

  function save() {
    const method = chosen();
    if (!method) return;
    const data: Record<string, string> = { _method: method };
    form(method)
      ?.querySelectorAll<Field>(FIELDS)
      .forEach((el) => {
        if (el.id) data[el.id] = el.value;
      });
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  }

  function restore() {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    try {
      const data = JSON.parse(raw) as Record<string, string>;
      const method = data._method as FulfillmentMethod;
      if (method !== 'shipping' && method !== 'pickup') return;
      show(method);
      form(method)
        ?.querySelectorAll<Field>(FIELDS)
        .forEach((el) => {
          if (el.id && data[el.id] !== undefined) el.value = data[el.id];
        });
    } catch {
      sessionStorage.removeItem(STORAGE_KEY);
    }
  }

  tabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      const method = tab.dataset.tab as FulfillmentMethod;
      if (method === chosen()) return;
      show(method);
      save();
      document.dispatchEvent(new CustomEvent('cart:fulfillment'));
    });
  });

  // Masks run before the save listeners below, so what is saved is masked
  ['shipping-phone', 'pickup-phone'].forEach((id) => {
    const el = find<HTMLInputElement>(`#${id}`);
    if (!el) return;
    const applyMask = () => {
      const masked = maskPhone(el.value);
      el.value = masked;
      el.setSelectionRange(masked.length, masked.length);
    };
    el.addEventListener('input', applyMask);
    el.addEventListener('change', applyMask);
  });

  // ZIP: digits only, then city and state from Zippopotam.us cSpell:ignore Zippopotam
  const zipInput = find<HTMLInputElement>('#shipping-zip');
  const cityInput = find<HTMLInputElement>('#shipping-city');
  const stateSelect = find<HTMLSelectElement>('#shipping-state');

  zipInput?.addEventListener('input', () => {
    zipInput.value = zipInput.value.replace(/\D/g, '').slice(0, 5);
  });
  zipInput?.addEventListener('blur', async () => {
    const zip = zipInput.value;
    if (zip.length !== 5) return;
    try {
      const res = await fetch(`https://api.zippopotam.us/us/${zip}`);
      if (!res.ok) return;
      const data = (await res.json()) as {
        places: Array<{ 'place name': string; 'state abbreviation': string }>;
      };
      const place = data.places?.[0];
      if (!place) return;
      // A change event saves the form and lets the cart page recheck its hint
      const fill = (el: Field | null, value: string) => {
        if (!el || el.value) return;
        el.value = value;
        el.dispatchEvent(new Event('change', { bubbles: true }));
      };
      fill(cityInput, place['place name']);
      fill(stateSelect, place['state abbreviation']);
    } catch {
      /* silent */
    }
  });

  selector.querySelectorAll<Field>(FIELDS).forEach((el) => {
    el.addEventListener('change', save);
    el.addEventListener('input', save);
  });

  restore();
  // Ship to Me unless the shopper said otherwise
  if (!chosen()) show('shipping');
  initFloatSelects(selector);
}

let initialized = false;

// Called once from FulfillmentSelector.astro's script tag. This module does NOT
// re-execute on a view-transition swap, so the listeners are registered once
// here; initFulfillmentSelector re-runs on every astro:page-load and sets up
// whichever selector is on the new page.
export function init(): void {
  if (initialized) return;
  initialized = true;

  document.addEventListener('astro:page-load', initFulfillmentSelector);

  // cSpell:ignore giftcard
  document.addEventListener('cart:giftcard', (e: Event) => {
    const { hasGiftCard } = (e as CustomEvent<{ hasGiftCard: boolean }>).detail;
    document
      .getElementById('gift-card-shipping-disclaimer')
      ?.classList.toggle('hidden', !hasGiftCard);
  });
}
