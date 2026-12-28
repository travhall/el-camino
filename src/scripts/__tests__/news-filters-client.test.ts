/**
 * The News filters' behaviour: filtering as you click on desktop, sheets with
 * one apply on a phone, tag search and the Sort menu. Each test imports a fresh
 * copy (the module holds state) and its window/document listeners are removed.
 */
// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const { coordinateExit, navigate, fitRail } = vi.hoisted(() => ({
  // Run the exit animation callback straight away.
  coordinateExit: vi.fn((callback: () => void) => callback()),
  navigate: vi.fn(),
  fitRail: vi.fn(),
}));

vi.mock('@/lib/filterCoordinator', () => ({
  FilterCoordinator: { coordinateExit },
  GRID_CONFIGS: { article: 'ARTICLE_GRID_CONFIG' },
}));
vi.mock('astro:transitions/client', () => ({ navigate }));
vi.mock('../fitRail', () => ({ fitRail }));

type Recorded = {
  target: Window | Document;
  type: string;
  listener: EventListenerOrEventListenerObject;
};
let recorded: Recorded[] = [];

const $ = <T extends HTMLElement = HTMLElement>(selector: string) =>
  document.querySelector<T>(selector)!;
const input = (name: string, value: string) =>
  $<HTMLInputElement>(`input[name="${name}"][value="${value}"]`);

function setViewport(width: number): void {
  Object.defineProperty(window, 'innerWidth', {
    value: width,
    configurable: true,
    writable: true,
  });
}

const box = (name: string, value: string, checked = false) =>
  `<input type="checkbox" name="${name}" value="${value}"${checked ? ' checked' : ''}>`;
const radio = (name: string, value: string, checked = false) =>
  `<input type="radio" name="${name}" value="${value}"${checked ? ' checked' : ''}>`;

function setupDom(): void {
  document.body.style.overflow = '';
  document.body.innerHTML = `
    <header id="site-header"></header>
    <div class="lf-dock">
      <button type="button" data-open-sheet="category">Category</button>
      <button type="button" data-open-sheet="filter">Filter</button>
      <button type="button" data-open-sheet="sort">Sort</button>
    </div>
    <div id="news-filter-overlay"></div>
    <div id="news-filter-container" data-sheet="">
      <form id="news-filter-form" action="/news">
        <h2 data-sheet-title>Filter</h2>
        <button type="button" data-sheet-close>Close</button>
        <button type="button" data-section-toggle="news-categories" aria-controls="cats" aria-expanded="true"></button>
        <div id="cats">${box('categories', 'shop-news')}${box('categories', 'news')}</div>
        <input type="search" data-tag-search>
        <label class="news-tag" data-name="block party">${box('tags', 'block-party')}</label>
        <label class="news-tag" data-name="skate jam">${box('tags', 'skate-jam', true)}</label>
        <p data-tag-none hidden></p>
        ${radio('dateRange', '', true)}${radio('dateRange', 'week')}
        ${radio('sort', 'newest', true)}${radio('sort', 'oldest')}
        <button type="button" data-sheet-clear>Clear</button>
        <button type="submit" data-sheet-done>Show articles</button>
      </form>
    </div>`;
}

async function freshInit() {
  vi.resetModules();
  const mod = await import('../news-filters-client');
  mod.init();
  document.dispatchEvent(new Event('astro:page-load'));
  return mod;
}

const tick = (name: string, value: string) => {
  const element = input(name, value);
  element.checked = true;
  element.dispatchEvent(new Event('change', { bubbles: true }));
};

const sheet = () => $('#news-filter-container').dataset.sheet;

beforeEach(() => {
  vi.useFakeTimers();
  setViewport(1280);
  setupDom();
  sessionStorage.clear();
  history.replaceState({}, '', '/news?tags=skate-jam');
  coordinateExit.mockClear();
  navigate.mockClear();
  fitRail.mockClear();
  for (const target of [window, document] as const) {
    const add = target.addEventListener.bind(target);
    vi.spyOn(target, 'addEventListener').mockImplementation(
      (type: string, listener: EventListenerOrEventListenerObject, o?) => {
        recorded.push({ target, type, listener });
        add(type, listener, o);
      }
    );
  }
});

afterEach(() => {
  recorded.forEach(({ target, type, listener }) =>
    target.removeEventListener(type, listener)
  );
  recorded = [];
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('news-filters-client', () => {
  it('a second init() registers nothing further', async () => {
    const mod = await freshInit();
    const count = recorded.length;
    mod.init();
    expect(recorded.length).toBe(count);
  });

  it('does nothing on a page with no filter form', async () => {
    $('#news-filter-form').remove();
    await freshInit();
    expect(fitRail).not.toHaveBeenCalled();
  });

  describe('desktop', () => {
    it('filters after a short wait, leaving defaults out of the address', async () => {
      await freshInit();
      tick('categories', 'shop-news');
      expect(navigate).not.toHaveBeenCalled();
      vi.advanceTimersByTime(150);
      expect(navigate).toHaveBeenCalledWith(
        expect.stringMatching(/\/news\?categories=shop-news&tags=skate-jam$/)
      );
      expect(coordinateExit).toHaveBeenCalled();
    });

    it('a burst of changes is one navigation', async () => {
      await freshInit();
      tick('categories', 'shop-news');
      tick('categories', 'news');
      vi.advanceTimersByTime(150);
      expect(navigate).toHaveBeenCalledTimes(1);
    });

    it('a pick in the Sort menu keeps the filters', async () => {
      await freshInit();
      document.body.dispatchEvent(
        new CustomEvent('sortpick', {
          bubbles: true,
          detail: { id: 'news-sort', value: 'oldest' },
        })
      );
      expect(navigate).toHaveBeenCalledWith(
        expect.stringMatching(/tags=skate-jam&sort=oldest$/)
      );
    });

    it('ignores a pick from another menu', async () => {
      await freshInit();
      document.body.dispatchEvent(
        new CustomEvent('sortpick', {
          bubbles: true,
          detail: { id: 'shop-sort', value: 'oldest' },
        })
      );
      expect(navigate).not.toHaveBeenCalled();
    });
  });

  describe('tag search', () => {
    const type = (value: string) => {
      const field = $<HTMLInputElement>('[data-tag-search]');
      field.value = value;
      field.dispatchEvent(new Event('input', { bubbles: true }));
    };
    const hits = () =>
      Array.from(document.querySelectorAll('.news-tag.is-hit')).map(
        (e) => (e as HTMLElement).dataset.name
      );

    it('shows matching tags that are not yet picked, and says when none', async () => {
      await freshInit();
      type('  BLOCK ');
      expect(hits()).toEqual(['block party']);
      expect($('[data-tag-none]').hidden).toBe(true);
      type('skate');
      expect(hits()).toEqual([]);
      expect($('[data-tag-none]').hidden).toBe(false);
      type('');
      expect(hits()).toEqual([]);
      expect($('[data-tag-none]').hidden).toBe(true);
    });

    it('Enter in the field does not apply the form', async () => {
      await freshInit();
      const event = new KeyboardEvent('keydown', {
        key: 'Enter',
        bubbles: true,
        cancelable: true,
      });
      $('[data-tag-search]').dispatchEvent(event);
      expect(event.defaultPrevented).toBe(true);
    });
  });

  describe('phone', () => {
    beforeEach(() => setViewport(390));

    const open = (name: string) => $(`[data-open-sheet="${name}"]`).click();

    it('opens a sheet: names it, locks the page, lowers the header', async () => {
      await freshInit();
      open('category');
      expect(sheet()).toBe('category');
      expect($('[data-sheet-title]').textContent).toBe('Category');
      expect(document.body.style.overflow).toBe('hidden');
      expect($('#site-header').style.zIndex).toBe('9');
      expect($('#news-filter-container').getAttribute('role')).toBe('dialog');
    });

    it.each([
      ['Close', () => $('[data-sheet-close]').click()],
      ['the backdrop', () => $('#news-filter-overlay').click()],
      [
        'Escape',
        () =>
          document.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'Escape' })
          ),
      ],
    ])('%s closes it', async (_name, close) => {
      await freshInit();
      open('filter');
      close();
      expect(sheet()).toBe('');
      expect(document.body.style.overflow).toBe('');
      expect($('#site-header').style.zIndex).toBe('');
    });

    it('waits for Show before filtering', async () => {
      await freshInit();
      open('category');
      tick('categories', 'news');
      vi.advanceTimersByTime(500);
      expect(navigate).not.toHaveBeenCalled();
      $('[data-sheet-done]').click();
      expect(navigate).toHaveBeenCalledWith(
        expect.stringMatching(/categories=news/)
      );
      expect(sheet()).toBe('');
    });

    it('Show with nothing changed only closes', async () => {
      await freshInit();
      open('filter');
      $('[data-sheet-done]').click();
      expect(navigate).not.toHaveBeenCalled();
      expect(sheet()).toBe('');
    });

    it('a Sort choice applies at once', async () => {
      await freshInit();
      open('sort');
      tick('sort', 'oldest');
      expect(navigate).toHaveBeenCalledWith(
        expect.stringMatching(/sort=oldest/)
      );
    });

    it('Clear empties only what the sheet shows', async () => {
      await freshInit();
      tick('categories', 'news');
      tick('dateRange', 'week');
      open('filter');
      $('[data-sheet-clear]').click();
      expect(input('tags', 'skate-jam').checked).toBe(false);
      expect(input('dateRange', '').checked).toBe(true);
      expect(input('categories', 'news').checked).toBe(true);
      open('category');
      $('[data-sheet-clear]').click();
      expect(input('categories', 'news').checked).toBe(false);
    });
  });

  it('folds a group and remembers it', async () => {
    await freshInit();
    $('[data-section-toggle]').click();
    expect($('#cats').classList.contains('is-closed')).toBe(true);
    expect(sessionStorage.getItem('news-filter-section-categories')).toBe(
      'closed'
    );
    $('[data-section-toggle]').click();
    expect($('#cats').classList.contains('is-closed')).toBe(false);
  });

  it('restores a shut group on the next load', async () => {
    sessionStorage.setItem('news-filter-section-categories', 'closed');
    await freshInit();
    expect($('#cats').classList.contains('is-closed')).toBe(true);
    expect($('[data-section-toggle]').getAttribute('aria-expanded')).toBe(
      'false'
    );
  });

  it('leaving the page unlocks it and drops a pending filter', async () => {
    await freshInit();
    tick('categories', 'news');
    document.dispatchEvent(new Event('astro:before-preparation'));
    vi.advanceTimersByTime(500);
    expect(navigate).not.toHaveBeenCalled();
    expect(document.body.style.overflow).toBe('');
  });
});
