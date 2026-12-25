/**
 * The chips above a listing's grid. Each test does a fresh `vi.resetModules()`
 * + dynamic import because the module holds module-level state. Listeners it
 * puts on `window` and `document` are recorded and removed after each test.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const { initializeCoordinator } = vi.hoisted(() => ({
  initializeCoordinator: vi.fn(),
}));

vi.mock('@/lib/filterCoordinator', () => ({
  FilterCoordinator: { initialize: initializeCoordinator },
}));

type Recorded = {
  target: Window | Document;
  type: string;
  listener: EventListenerOrEventListenerObject;
};
let recorded: Recorded[] = [];

const NAMES = { tees: 'Tees & Tops', hats: 'Hats' };
const BASE = { path: '/category/apparel', children: ['tees', 'hats'] };

async function start(url = '/shop/all', base?: typeof BASE) {
  window.history.pushState({}, '', url);
  document.body.innerHTML = `
    <h1>Apparel</h1>
    <div data-listing ${base ? `data-category-base='${JSON.stringify(base)}'` : ''}>
      <div id="applied-filters-container" tabindex="-1" class="no-filters"
        data-category-names='${JSON.stringify(NAMES)}'>
        <div id="applied-filters-row"></div>
        <div id="applied-filters-live-region"></div>
      </div>
      <button type="button" id="elsewhere" data-clear-all-filters>Clear all</button>
    </div>`;
  vi.resetModules();
  const mod = await import('../applied-filters-client');
  mod.init();
}

const show = (detail: Record<string, unknown>) =>
  window.dispatchEvent(
    new CustomEvent('filterchange', {
      detail: {
        brands: [],
        categories: [],
        availability: false,
        onSale: false,
        sort: 'brand',
        ...detail,
      },
    })
  );

const container = () => document.getElementById('applied-filters-container')!;
const chips = () => [
  ...document.querySelectorAll<HTMLButtonElement>(
    '#applied-filters-row button'
  ),
];
const labels = () =>
  chips().map((c) => c.querySelector('span')?.textContent ?? c.textContent);
const chip = (label: string) =>
  chips()[labels().indexOf(label)] as HTMLButtonElement;
const region = () =>
  document.getElementById('applied-filters-live-region')!.textContent;
const here = () => window.location.pathname + window.location.search;
const wait = () => new Promise((resolve) => setTimeout(resolve, 80));

beforeEach(() => {
  recorded = [];
  for (const target of [window, document] as const) {
    const real = target.addEventListener.bind(target);
    vi.spyOn(target, 'addEventListener').mockImplementation(((
      type: string,
      listener: EventListenerOrEventListenerObject,
      options?: boolean | AddEventListenerOptions
    ) => {
      recorded.push({ target, type, listener });
      real(type, listener, options);
    }) as typeof target.addEventListener);
  }
});

afterEach(() => {
  recorded.forEach(({ target, type, listener }) =>
    target.removeEventListener(type, listener)
  );
  vi.restoreAllMocks();
});

describe('drawing the chips', () => {
  it('draws one chip for each choice, then Clear all', async () => {
    await start();
    show({
      brands: ['Baker'],
      categories: ['tees', 'unknown'],
      availability: true,
      onSale: true,
    });
    expect(labels()).toEqual([
      'Baker',
      'Tees & Tops',
      'unknown',
      'In stock',
      'On sale',
      'Clear all',
    ]);
    expect(container().classList.contains('no-filters')).toBe(false);
    expect(chip('Baker').getAttribute('aria-label')).toBe(
      'Remove Baker filter'
    );
  });

  it('hides the row when nothing is chosen', async () => {
    await start();
    show({ brands: ['Baker'] });
    show({});
    expect(chips()).toEqual([]);
    expect(container().classList.contains('no-filters')).toBe(true);
  });
});

describe('removing a choice', () => {
  it('takes only that one out of the address', async () => {
    await start(
      '/shop/all?brands=Baker&brands=Spitfire&availability=true&onSale=true&sort=price-asc'
    );
    show({ brands: ['Baker', 'Spitfire'], availability: true, onSale: true });
    chip('Baker').click();
    expect(here()).toBe(
      '/shop/all?brands=Spitfire&availability=true&onSale=true&sort=price-asc'
    );
  });

  it('turns off a switch from its chip', async () => {
    await start('/shop/all?availability=true&onSale=true');
    show({ availability: true, onSale: true });
    chip('In stock').click();
    expect(here()).toBe('/shop/all?onSale=true');
    window.history.pushState({}, '', '/shop/all?onSale=true');
    chip('On sale').click();
    expect(here()).toBe('/shop/all');
  });

  it('returns a subcategory page to its parent', async () => {
    await start('/category/apparel/tees', BASE);
    show({ categories: ['tees'] });
    chip('Tees & Tops').click();
    expect(here()).toBe('/category/apparel');
  });

  it('clears everything but keeps the order, from either button', async () => {
    await start('/shop/all?brands=Baker&sort=price-desc');
    show({ brands: ['Baker'] });
    chip('Clear all').click();
    expect(here()).toBe('/shop/all?sort=price-desc');
    window.history.pushState({}, '', '/shop/all?brands=Baker');
    document.getElementById('elsewhere')!.click();
    expect(here()).toBe('/shop/all');
  });

  it('moves focus along the row and says what went', async () => {
    await start('/shop/all?brands=Baker&brands=Spitfire');
    show({ brands: ['Baker', 'Spitfire'] });
    chip('Baker').click();
    expect(document.activeElement).toBe(chip('Spitfire'));
    await wait();
    expect(region()).toBe('Baker filter removed');
    chip('Spitfire').click();
    expect(document.activeElement).toBe(document.querySelector('h1'));
  });

  it('leaves focus alone for a change made elsewhere', async () => {
    await start();
    show({ brands: ['Baker'] });
    expect(document.activeElement).toBe(document.body);
  });
});
