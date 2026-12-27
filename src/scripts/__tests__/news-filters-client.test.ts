/**
 * Characterization tests for news-filters-client (plan 226, extracted from the
 * main inline script in NewsFilters.astro). Each test does a fresh
 * `vi.resetModules()` + dynamic import because the module holds module-level
 * state (the `initialized` guard and the current NewsFiltersManager).
 *
 * The module registers listeners on `window` and `document` that outlive a
 * test, so every `addEventListener` call on them is recorded in `beforeEach`
 * and undone in `afterEach`; otherwise an earlier test's copy of the module
 * would also react to the events a later test dispatches.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const { coordinateExit, navigate } = vi.hoisted(() => ({
  // Run the exit animation callback straight away.
  coordinateExit: vi.fn((callback: () => void) => callback()),
  navigate: vi.fn(),
}));

vi.mock('@/lib/filterCoordinator', () => ({
  FilterCoordinator: { coordinateExit },
  GRID_CONFIGS: { article: 'ARTICLE_GRID_CONFIG' },
}));

vi.mock('astro:transitions/client', () => ({ navigate }));

type Recorded = {
  target: Window | Document;
  type: string;
  listener: EventListenerOrEventListenerObject;
};
let recorded: Recorded[] = [];

function setViewport(width: number): void {
  Object.defineProperty(window, 'innerWidth', {
    value: width,
    configurable: true,
    writable: true,
  });
}

function setupDom(): void {
  document.body.style.overflow = '';
  document.body.innerHTML = `
    <header id="site-header"></header>
    <button id="mobile-news-filter-toggle" type="button">Filters</button>
    <div id="mobile-news-filter-overlay" class="pointer-events-none opacity-0"></div>
    <div id="news-filter-container" class="opacity-0 pointer-events-none translate-y-full">
      <button id="mobile-news-filter-close" type="button">Close</button>
      <form id="news-filter-form" action="/news">
        <div class="filter-section">
          <button type="button" data-section-toggle="news-categories" aria-controls="news-categories-content" aria-expanded="true"></button>
          <button type="button" data-clear-categories>Clear categories</button>
          <div id="news-categories-content">
            <input type="checkbox" name="categories" value="shop-news">
            <input type="checkbox" name="categories" value="news">
          </div>
        </div>
        <div class="filter-section">
          <button type="button" data-section-toggle="news-tags" aria-controls="news-tags-content" aria-expanded="true"></button>
          <button type="button" data-clear-tags>Clear tags</button>
          <div id="news-tags-content">
            <input type="checkbox" name="tags" value="event">
            <input type="checkbox" name="tags" value="skate" checked>
          </div>
        </div>
        <button type="submit" id="mobile-apply-filters" data-default-text="Apply Filters">Apply Filters</button>
      </form>
      <button type="button" data-clear-all-news-filters>Clear all</button>
    </div>
  `;
}

async function freshInit() {
  vi.resetModules();
  const mod = await import('../news-filters-client');
  mod.init();
  return mod;
}

/** What the page does once Astro finishes loading: builds the manager. */
function pageLoad(): void {
  document.dispatchEvent(new Event('astro:page-load'));
}

const $ = <T extends HTMLElement = HTMLElement>(selector: string) =>
  document.querySelector(selector) as T;
const category = (value: string) =>
  $<HTMLInputElement>(`input[name="categories"][value="${value}"]`);
const tag = (value: string) =>
  $<HTMLInputElement>(`input[name="tags"][value="${value}"]`);
const applyButton = () => $<HTMLButtonElement>('#mobile-apply-filters');
const formAction = () => $<HTMLFormElement>('#news-filter-form').action;

function tick(box: HTMLInputElement, checked: boolean): void {
  box.checked = checked;
  box.dispatchEvent(new Event('change', { bubbles: true }));
}

describe('news-filters-client', () => {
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
    coordinateExit.mockClear();
    navigate.mockClear();
    sessionStorage.clear();
    window.history.pushState({}, '', '/news');
    setViewport(1280);
    setupDom();
  });

  afterEach(() => {
    for (const { target, type, listener } of recorded) {
      target.removeEventListener(type, listener);
    }
    vi.restoreAllMocks();
    vi.useRealTimers();
    document.body.innerHTML = '';
    document.body.style.overflow = '';
  });

  describe('init', () => {
    it('registers the page-load and before-preparation handlers', async () => {
      await freshInit();

      expect(recorded.map((r) => r.type).sort()).toEqual([
        'astro:before-preparation',
        'astro:page-load',
      ]);
    });

    it('is guarded: a second init() registers nothing further', async () => {
      const mod = await freshInit();
      const before = recorded.length;
      mod.init();

      expect(recorded).toHaveLength(before);
    });

    it('does nothing for a page with no filter form', async () => {
      $('#news-filter-form').remove();
      await freshInit();

      expect(() => pageLoad()).not.toThrow();
      expect(
        $('#news-filter-container').classList.contains('translate-y-full')
      ).toBe(true);
    });
  });

  describe('the instance', () => {
    it('parks the drawer off-screen for the viewport: bottom on a phone, right on a tablet, neither on desktop', async () => {
      const container = () => $('#news-filter-container');
      await freshInit();

      setViewport(500);
      pageLoad();
      expect(container().classList.contains('translate-y-full')).toBe(true);
      expect(container().classList.contains('translate-x-full')).toBe(false);

      setViewport(900);
      pageLoad();
      expect(container().classList.contains('translate-x-full')).toBe(true);
      expect(container().classList.contains('translate-y-full')).toBe(false);

      setViewport(1280);
      pageLoad();
      expect(container().classList.contains('translate-x-full')).toBe(false);
      expect(container().classList.contains('translate-y-full')).toBe(false);
    });

    it('a second page-load destroys the previous instance instead of stacking listeners', async () => {
      vi.useFakeTimers();
      await freshInit();
      pageLoad();
      pageLoad();

      tick(category('news'), true);
      vi.advanceTimersByTime(150);

      expect(navigate).toHaveBeenCalledTimes(1);
    });
  });

  describe('the mobile drawer', () => {
    async function setupPhone() {
      setViewport(500);
      await freshInit();
      pageLoad();
    }

    it('opens from the toggle: lowers the header, reveals panel and overlay, locks scroll', async () => {
      await setupPhone();

      $('#mobile-news-filter-toggle').click();

      expect($('#site-header').style.zIndex).toBe('9');
      const overlay = $('#mobile-news-filter-overlay');
      expect(overlay.classList.contains('opacity-0')).toBe(false);
      expect(overlay.classList.contains('pointer-events-none')).toBe(false);
      const panel = $('#news-filter-container');
      expect(panel.classList.contains('translate-y-full')).toBe(false);
      expect(panel.classList.contains('opacity-0')).toBe(false);
      expect(panel.classList.contains('pointer-events-none')).toBe(false);
      expect(document.body.style.overflow).toBe('hidden');
    });

    it('opens a tablet panel from the right instead of the bottom', async () => {
      setViewport(900);
      await freshInit();
      pageLoad();

      $('#mobile-news-filter-toggle').click();

      expect(
        $('#news-filter-container').classList.contains('translate-x-full')
      ).toBe(false);
    });

    it.each([
      ['the close button', '#mobile-news-filter-close'],
      ['the overlay', '#mobile-news-filter-overlay'],
    ])(
      'closes from %s and restores the header after the transition',
      async (_name, selector) => {
        vi.useFakeTimers();
        await setupPhone();
        $('#mobile-news-filter-toggle').click();

        $(selector).click();

        expect(
          $('#news-filter-container').classList.contains('translate-y-full')
        ).toBe(true);
        expect(
          $('#news-filter-container').classList.contains('opacity-0')
        ).toBe(true);
        expect(document.body.style.overflow).toBe('');
        // Until the transition ends (or the 350 ms fallback fires) the header
        // stays lowered.
        expect($('#site-header').style.zIndex).toBe('9');

        vi.advanceTimersByTime(350);

        expect($('#site-header').style.zIndex).toBe('');
        expect(
          $('#news-filter-container').classList.contains('pointer-events-none')
        ).toBe(true);
        expect(
          $('#mobile-news-filter-overlay').classList.contains(
            'pointer-events-none'
          )
        ).toBe(true);
      }
    );

    it('completes the close once even if both transitionend and the fallback fire', async () => {
      vi.useFakeTimers();
      await setupPhone();
      $('#mobile-news-filter-toggle').click();
      $('#mobile-news-filter-close').click();

      $('#news-filter-container').dispatchEvent(new Event('transitionend'));
      expect($('#site-header').style.zIndex).toBe('');

      // Reopen: the late 350 ms fallback must not touch the header again.
      $('#mobile-news-filter-toggle').click();
      vi.advanceTimersByTime(350);
      expect($('#site-header').style.zIndex).toBe('9');
    });

    it('re-parks a closed drawer when the viewport crosses the phone/tablet boundary, but not an open one', async () => {
      await setupPhone();
      setViewport(900);
      window.dispatchEvent(new Event('resize'));
      expect(
        $('#news-filter-container').classList.contains('translate-x-full')
      ).toBe(true);

      $('#mobile-news-filter-toggle').click();
      setViewport(500);
      window.dispatchEvent(new Event('resize'));
      expect(
        $('#news-filter-container').classList.contains('translate-y-full')
      ).toBe(false);
    });
  });

  describe('accordions', () => {
    const content = (id: string) => document.getElementById(id) as HTMLElement;

    it('toggles a section, updates aria-expanded, and remembers the state under its own key', async () => {
      await freshInit();
      pageLoad();
      const toggle = $('[data-section-toggle="news-tags"]');

      toggle.click();
      expect(content('news-tags-content').classList.contains('is-closed')).toBe(
        true
      );
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
      expect(sessionStorage.getItem('news-filter-section-tags')).toBe('closed');
      expect(
        sessionStorage.getItem('news-filter-section-categories')
      ).toBeNull();

      toggle.click();
      expect(content('news-tags-content').classList.contains('is-closed')).toBe(
        false
      );
      expect(toggle.getAttribute('aria-expanded')).toBe('true');
      expect(sessionStorage.getItem('news-filter-section-tags')).toBe('open');
    });

    it('restores a saved closed state without animating, then re-enables the transition', async () => {
      vi.useFakeTimers();
      sessionStorage.setItem('news-filter-section-categories', 'closed');
      await freshInit();
      pageLoad();

      const el = content('news-categories-content');
      expect(el.classList.contains('is-closed')).toBe(true);
      expect(
        $('[data-section-toggle="news-categories"]').getAttribute(
          'aria-expanded'
        )
      ).toBe('false');
      expect(el.style.transition).toBe('none');

      vi.advanceTimersByTime(100);
      expect(el.style.transition).toBe('');
      expect(content('news-tags-content').classList.contains('is-closed')).toBe(
        false
      );
    });
  });

  describe('desktop: filtering as you click', () => {
    it('submits a category change after a 150 ms debounce, navigating through the coordinator', async () => {
      vi.useFakeTimers();
      await freshInit();
      pageLoad();

      tick(category('shop-news'), true);
      expect(navigate).not.toHaveBeenCalled();
      vi.advanceTimersByTime(150);

      expect(coordinateExit).toHaveBeenCalledTimes(1);
      const [, targetUrl, config] = coordinateExit.mock.calls[0] as unknown[];
      expect(config).toBe('ARTICLE_GRID_CONFIG');
      expect(targetUrl).toBe(`${formAction()}?categories=shop-news&tags=skate`);
      expect(navigate).toHaveBeenCalledWith(targetUrl);
    });

    it('collapses a burst of changes into one navigation', async () => {
      vi.useFakeTimers();
      await freshInit();
      pageLoad();

      tick(category('shop-news'), true);
      vi.advanceTimersByTime(100);
      tick(category('news'), true);
      vi.advanceTimersByTime(100);
      expect(navigate).not.toHaveBeenCalled();
      vi.advanceTimersByTime(50);

      expect(navigate).toHaveBeenCalledTimes(1);
      expect(navigate).toHaveBeenCalledWith(
        `${formAction()}?categories=shop-news&categories=news&tags=skate`
      );
    });

    it('navigates to the bare form action when nothing is selected', async () => {
      vi.useFakeTimers();
      tag('skate').checked = false;
      await freshInit();
      pageLoad();

      tick(category('news'), true);
      tick(category('news'), false);
      vi.advanceTimersByTime(150);

      expect(navigate).toHaveBeenCalledWith(formAction());
    });

    it('a tablet (below 1024 px) still waits for Apply: no live filtering', async () => {
      vi.useFakeTimers();
      setViewport(900);
      await freshInit();
      pageLoad();

      tick(category('news'), true);
      tick(tag('event'), true);
      vi.advanceTimersByTime(500);

      expect(navigate).not.toHaveBeenCalled();
    });

    it('shrinking from desktop to a tablet width waits for Apply from then on', async () => {
      vi.useFakeTimers();
      await freshInit();
      pageLoad();

      setViewport(900);
      window.dispatchEvent(new Event('resize'));
      tick(tag('event'), true);
      vi.advanceTimersByTime(500);

      expect(navigate).not.toHaveBeenCalled();
    });

    it('a checkbox change on a phone does nothing until the filters are applied', async () => {
      vi.useFakeTimers();
      setViewport(500);
      await freshInit();
      pageLoad();

      tick(category('news'), true);
      vi.advanceTimersByTime(500);

      expect(navigate).not.toHaveBeenCalled();
    });
  });

  describe('tags', () => {
    it('a tag box filters like any other on desktop', async () => {
      vi.useFakeTimers();
      await freshInit();
      pageLoad();

      tick(tag('event'), true);
      vi.advanceTimersByTime(150);

      expect(navigate).toHaveBeenCalledWith(
        `${formAction()}?tags=event&tags=skate`
      );
    });

    it('leaves Apply to submit the form on a phone', async () => {
      setViewport(500);
      await freshInit();
      pageLoad();
      tick(tag('event'), true);

      const click = new MouseEvent('click', {
        bubbles: true,
        cancelable: true,
      });
      applyButton().dispatchEvent(click);

      expect(click.defaultPrevented).toBe(false);
    });
  });

  describe('clearing', () => {
    it('Clear categories unticks them and, on desktop, submits', async () => {
      vi.useFakeTimers();
      await freshInit();
      pageLoad();
      category('shop-news').checked = true;
      category('news').checked = true;

      $('[data-clear-categories]').click();

      expect(category('shop-news').checked).toBe(false);
      expect(category('news').checked).toBe(false);
      vi.advanceTimersByTime(150);
      expect(navigate).toHaveBeenCalledWith(`${formAction()}?tags=skate`);
    });

    it('Clear categories only unticks on a phone', async () => {
      vi.useFakeTimers();
      setViewport(500);
      await freshInit();
      pageLoad();
      category('news').checked = true;

      $('[data-clear-categories]').click();
      vi.advanceTimersByTime(500);

      expect(category('news').checked).toBe(false);
      expect(navigate).not.toHaveBeenCalled();
    });

    it('Clear tags unticks them and, on desktop, submits', async () => {
      vi.useFakeTimers();
      await freshInit();
      pageLoad();

      $('[data-clear-tags]').click();

      expect(tag('skate').checked).toBe(false);
      vi.advanceTimersByTime(150);
      expect(navigate).toHaveBeenCalledWith(formAction());
    });

    it('Clear tags only unticks on a phone', async () => {
      vi.useFakeTimers();
      setViewport(500);
      await freshInit();
      pageLoad();

      $('[data-clear-tags]').click();
      vi.advanceTimersByTime(500);

      expect(tag('skate').checked).toBe(false);
      expect(navigate).not.toHaveBeenCalled();
    });

    it('Clear all goes to /news through the coordinator', async () => {
      await freshInit();
      pageLoad();

      $('[data-clear-all-news-filters]').click();

      expect(coordinateExit).toHaveBeenCalledTimes(1);
      const [, targetUrl, config] = coordinateExit.mock.calls[0] as unknown[];
      expect(targetUrl).toBe('/news');
      expect(config).toBe('ARTICLE_GRID_CONFIG');
      expect(navigate).toHaveBeenCalledWith('/news');
    });
  });

  describe('lifecycle', () => {
    it('astro:before-preparation destroys the instance: listeners stop and scroll and header are restored', async () => {
      vi.useFakeTimers();
      setViewport(500);
      await freshInit();
      pageLoad();
      $('#mobile-news-filter-toggle').click();
      expect(document.body.style.overflow).toBe('hidden');
      expect($('#site-header').style.zIndex).toBe('9');

      document.dispatchEvent(new Event('astro:before-preparation'));

      expect(document.body.style.overflow).toBe('');
      expect($('#site-header').style.zIndex).toBe('');
      // Aborted: the toggle no longer opens the drawer.
      $('#mobile-news-filter-toggle').click();
      expect(document.body.style.overflow).toBe('');

      // The checkbox listeners are gone as well.
      setViewport(1280);
      tick(category('news'), true);
      vi.advanceTimersByTime(500);
      expect(navigate).not.toHaveBeenCalled();
    });

    it('navigating away cancels a filter change that is still inside its debounce', async () => {
      vi.useFakeTimers();
      await freshInit();
      pageLoad();

      tick(category('news'), true);
      vi.advanceTimersByTime(100);
      document.dispatchEvent(new Event('astro:before-preparation'));
      vi.advanceTimersByTime(500);

      expect(navigate).not.toHaveBeenCalled();
    });

    it('a new page-load after a swap builds a fresh working instance', async () => {
      vi.useFakeTimers();
      await freshInit();
      pageLoad();
      document.dispatchEvent(new Event('astro:before-preparation'));

      setupDom();
      pageLoad();
      tick(category('news'), true);
      vi.advanceTimersByTime(150);

      expect(navigate).toHaveBeenCalledTimes(1);
    });
  });
});
