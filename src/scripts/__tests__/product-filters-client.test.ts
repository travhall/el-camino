/**
 * The listing filters' browser side. Each test does a fresh `vi.resetModules()`
 * + dynamic import because the module holds module-level state. Listeners it
 * puts on `window` and `document` are recorded and removed after each test.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const { initializeCoordinator, resetCoordinator } = vi.hoisted(() => ({
  initializeCoordinator: vi.fn(),
  resetCoordinator: vi.fn(),
}));

vi.mock('@/lib/filterCoordinator', () => ({
  FilterCoordinator: {
    initialize: initializeCoordinator,
    reset: resetCoordinator,
  },
}));

type Recorded = {
  target: Window | Document;
  type: string;
  listener: EventListenerOrEventListenerObject;
};
let recorded: Recorded[] = [];

const BASE = { path: '/category/apparel', children: ['tees', 'hats'] };

function box(name: string, value: string, extra = ''): string {
  return `<label><input type="checkbox" name="${name}" value="${value}" ${extra}><span>${value}</span></label>`;
}

function setupDom(base?: typeof BASE): void {
  document.body.innerHTML = `
    <header id="site-header"></header>
    <div data-listing ${base ? `data-category-base='${JSON.stringify(base)}'` : ''}>
      <h1 data-listing-title data-default="Apparel">Apparel</h1>
      <p data-result-count></p>
      <div id="applied-filters-container" data-category-names='{"tees":"Tees & Tops","hats":"Hats"}'></div>
      <button type="button" data-open-sheet="category"><span data-dock-label="category">Category</span></button>
      <button type="button" data-open-sheet="filter"><span data-dock-label="filter">Filter</span></button>
      <button type="button" data-open-sheet="sort">Sort</button>
      <div id="mobile-filter-overlay"></div>
      <div id="filter-container" data-sheet="">
        <form id="filter-form">
          <h2 data-sheet-title></h2>
          <button type="button" id="mobile-filter-close">Close</button>
          <section>
            <button type="button" data-section-toggle="category" aria-controls="c" aria-expanded="true"></button>
            <span data-category-badge></span>
            <div id="c">
              ${box('categories', 'skate', 'data-parent')}
              <div data-children-of="skate" hidden>
                ${box('categories', 'decks')}
                ${box('categories', 'trucks')}
              </div>
              ${box('categories', 'tees')}
              ${box('categories', 'hats')}
            </div>
          </section>
          <section>
            <span data-brand-badge></span>
            <input type="search" data-brand-search>
            ${box('brands', 'Baker')}
            ${box('brands', 'Spitfire')}
          </section>
          <section>
            <input type="radio" name="sort" value="brand" checked>
            <input type="radio" name="sort" value="price-asc">
          </section>
          <input type="checkbox" role="switch" name="availability" value="true">
          <button type="button" data-sheet-clear>Clear</button>
          <button type="submit" data-sheet-done>Show products</button>
        </form>
      </div>
      <div id="filter-results-live-region"></div>
    </div>
  `;
}

async function start(base?: typeof BASE, url = '/category/apparel') {
  window.history.pushState({}, '', url);
  setupDom(base);
  vi.resetModules();
  const mod = await import('../product-filters-client');
  mod.init();
  document.dispatchEvent(new Event('astro:page-load'));
}

const input = (name: string, value: string) =>
  document.querySelector<HTMLInputElement>(
    `input[name="${name}"][value="${value}"]`
  )!;
const tick = (name: string, value: string) => input(name, value).click();
const click = (selector: string) =>
  document.querySelector<HTMLElement>(selector)!.click();
const text = (selector: string) =>
  document.querySelector(selector)!.textContent!.trim();
const sheet = () =>
  document.getElementById('filter-container')!.getAttribute('data-sheet');
const here = () => window.location.pathname + window.location.search;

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
  sessionStorage.clear();
});

afterEach(() => {
  recorded.forEach(({ target, type, listener }) =>
    target.removeEventListener(type, listener)
  );
  vi.restoreAllMocks();
});

describe('choosing filters', () => {
  it('writes the choice to the address as soon as a box is ticked', async () => {
    await start();
    const heard = vi.fn();
    window.addEventListener('filterchange', heard);

    tick('brands', 'Baker');
    tick('availability', 'true');

    expect(here()).toBe('/category/apparel?brands=Baker&availability=true');
    expect((heard.mock.lastCall![0] as CustomEvent).detail).toEqual({
      brands: ['Baker'],
      categories: [],
      availability: true,
      onSale: false,
      sort: 'brand',
    });
  });

  it('puts the sort order in the address', async () => {
    await start();
    tick('sort', 'price-asc');
    expect(here()).toBe('/category/apparel?sort=price-asc');
  });

  it('moves between the parent and subcategory addresses', async () => {
    await start(BASE);
    tick('categories', 'tees');
    expect(here()).toBe('/category/apparel/tees');
    tick('categories', 'hats');
    expect(here()).toBe('/category/apparel?categories=tees&categories=hats');
  });

  it('names the page after the one ticked subcategory', async () => {
    await start(BASE);
    tick('categories', 'tees');
    expect(text('h1')).toBe('Tees & Tops');
    tick('categories', 'tees');
    expect(text('h1')).toBe('Apparel');
  });

  it('counts what is ticked on the headers and the phone buttons', async () => {
    await start();
    tick('brands', 'Baker');
    tick('brands', 'Spitfire');
    tick('categories', 'hats');
    expect(text('[data-brand-badge]')).toBe('2');
    expect(text('[data-category-badge]')).toBe('1');
    expect(text('[data-dock-label="category"]')).toBe('Category (1)');
    expect(text('[data-dock-label="filter"]')).toBe('Filter (2)');
  });

  it('restores the order of a section left closed', async () => {
    sessionStorage.setItem('filter-section-category', 'closed');
    await start();
    expect(document.getElementById('c')!.classList.contains('is-closed')).toBe(
      true
    );
    click('[data-section-toggle="category"]');
    expect(sessionStorage.getItem('filter-section-category')).toBe('open');
  });
});

describe('a category with subcategories', () => {
  it('ticks them all with their parent and keeps only the parent', async () => {
    await start(undefined, '/shop/all');
    tick('categories', 'skate');
    expect(input('categories', 'decks').checked).toBe(true);
    expect(
      document.querySelector<HTMLElement>('[data-children-of="skate"]')!.hidden
    ).toBe(false);
    expect(here()).toBe('/shop/all?categories=skate');
    expect(text('[data-category-badge]')).toBe('1');
  });

  it('keeps the rest when one is unticked', async () => {
    await start(undefined, '/shop/all');
    tick('categories', 'skate');
    tick('categories', 'trucks');
    expect(input('categories', 'skate').checked).toBe(false);
    expect(here()).toBe('/shop/all?categories=decks');
  });
});

describe('the phone sheets', () => {
  it('opens the one asked for and closes it again', async () => {
    await start();
    click('[data-open-sheet="filter"]');
    expect(sheet()).toBe('filter');
    expect(text('[data-sheet-title]')).toBe('Filter');
    expect(document.body.style.overflow).toBe('hidden');
    click('#mobile-filter-close');
    expect(sheet()).toBe('');
    expect(document.body.style.overflow).toBe('');
  });

  it('closes on Escape, on the Show button and before leaving', async () => {
    await start();
    click('[data-open-sheet="category"]');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(sheet()).toBe('');
    click('[data-open-sheet="category"]');
    click('[data-sheet-done]');
    expect(sheet()).toBe('');
    click('[data-open-sheet="category"]');
    document.dispatchEvent(new Event('astro:before-preparation'));
    expect(sheet()).toBe('');
    expect(resetCoordinator).toHaveBeenCalled();
  });

  it('closes the Sort sheet once an order is picked', async () => {
    await start();
    click('[data-open-sheet="sort"]');
    tick('sort', 'price-asc');
    expect(sheet()).toBe('');
  });

  it('clears only what its own sheet holds', async () => {
    await start();
    tick('brands', 'Baker');
    tick('categories', 'hats');
    click('[data-open-sheet="filter"]');
    click('[data-sheet-clear]');
    expect(here()).toBe('/category/apparel?categories=hats');
  });

  it('narrows the brand list as you type', async () => {
    await start();
    const search = document.querySelector<HTMLInputElement>(
      '[data-brand-search]'
    )!;
    search.value = 'spit';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    expect(input('brands', 'Baker').closest('label')!.hidden).toBe(true);
    expect(input('brands', 'Spitfire').closest('label')!.hidden).toBe(false);
  });
});

describe('choices made elsewhere and results', () => {
  it('ticks the boxes to match', async () => {
    await start(undefined, '/shop/all');
    window.dispatchEvent(
      new CustomEvent('filterchange', {
        detail: {
          brands: ['Baker'],
          categories: ['skate'],
          availability: true,
          onSale: false,
          sort: 'price-asc',
        },
      })
    );
    expect(input('brands', 'Baker').checked).toBe(true);
    expect(input('categories', 'trucks').checked).toBe(true);
    expect(input('availability', 'true').checked).toBe(true);
    expect(input('sort', 'price-asc').checked).toBe(true);
  });

  it('writes the count everywhere it shows', async () => {
    await start();
    window.dispatchEvent(
      new CustomEvent('filterresult', { detail: { count: 4, total: 51 } })
    );
    expect(text('[data-result-count]')).toBe('4 of 51 products');
    expect(text('[data-sheet-done]')).toBe('Show 4 products');
  });
});
