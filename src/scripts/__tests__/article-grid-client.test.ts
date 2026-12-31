/**
 * Characterization tests for article-grid-client (plan 226, extracted from the
 * hoisted script in ArticleGrid.astro). The entrance itself is CSS
 * (styles/animations/card-entrance.css); this script only reveals the cards that
 * start hidden, as they are scrolled to.
 *
 * The module reads `prefers-reduced-motion` when it is first loaded, so each
 * test sets it up and then does a fresh `vi.resetModules()` + dynamic import. It
 * also registers listeners on `window` and `document` that outlive a test, so
 * every `addEventListener` call on them is recorded in `beforeEach` and undone
 * in `afterEach`.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

type Recorded = {
  target: Window | Document;
  type: string;
  listener: EventListenerOrEventListenerObject;
};
let recorded: Recorded[] = [];

type IOEntry = { isIntersecting: boolean; target: Element };

class FakeIntersectionObserver {
  static instances: FakeIntersectionObserver[] = [];
  observed: Element[] = [];
  unobserved: Element[] = [];
  constructor(
    public callback: (entries: IOEntry[], observer: unknown) => void,
    public options: IntersectionObserverInit
  ) {
    FakeIntersectionObserver.instances.push(this);
  }
  observe(element: Element) {
    this.observed.push(element);
  }
  unobserve(element: Element) {
    this.unobserved.push(element);
  }
  disconnect() {}
  trigger(entries: IOEntry[]) {
    this.callback(entries, this);
  }
}

let reducedMotion = false;

function card(opts: { id: string; classes?: string }): string {
  return `<div id="${opts.id}" class="article-card-wrapper ${opts.classes ?? 'opacity-0'}"></div>`;
}

function setupDom(html: string): void {
  document.body.innerHTML = html;
}

async function freshInit() {
  vi.resetModules();
  const mod = await import('../article-grid-client');
  mod.init();
  return mod;
}

function pageLoad(): void {
  document.dispatchEvent(new Event('astro:page-load'));
}

const $ = <T extends HTMLElement = HTMLElement>(selector: string) =>
  document.querySelector(selector) as T;
const instances = () => FakeIntersectionObserver.instances;
/** The observer that reveals the cards (the lazy-image one has a 100px margin). */
const cardObserver = () =>
  instances().find((i) => i.options.rootMargin === '200px')!;
const lazyObserver = () =>
  instances().find((i) => i.options.rootMargin === '100px')!;

describe('article-grid-client', () => {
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
    FakeIntersectionObserver.instances = [];
    vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver);
    (window as unknown as Record<string, unknown>).IntersectionObserver =
      FakeIntersectionObserver;
    reducedMotion = false;
    window.matchMedia = ((query: string) => ({
      matches: reducedMotion && query.includes('prefers-reduced-motion'),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      onchange: null,
      dispatchEvent: () => false,
    })) as typeof window.matchMedia;
    setupDom('');
  });

  afterEach(() => {
    for (const { target, type, listener } of recorded) {
      target.removeEventListener(type, listener);
    }
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    delete (window as unknown as Record<string, unknown>).IntersectionObserver;
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  describe('init', () => {
    it('registers page-load, articleGridReady and pageshow, in that order', async () => {
      await freshInit();

      expect(recorded.map((r) => r.type)).toEqual([
        'astro:page-load',
        'articleGridReady',
        'pageshow',
      ]);
    });

    it('is guarded: a second init() registers nothing further', async () => {
      const mod = await freshInit();
      mod.init();

      expect(recorded).toHaveLength(3);
    });
  });

  describe('page-load: the page', () => {
    it('makes the filterable grid visible', async () => {
      setupDom('<div id="filterable-article-grid" style="opacity: 0"></div>');
      await freshInit();

      pageLoad();

      expect($('#filterable-article-grid').style.opacity).toBe('1');
    });

    it('does nothing for a page with no cards', async () => {
      await freshInit();

      expect(() => pageLoad()).not.toThrow();
      expect(instances()).toHaveLength(0);
    });
  });

  describe('page-load: hidden cards', () => {
    it('with reduced motion, shows them at once and observes nothing', async () => {
      reducedMotion = true;
      setupDom(card({ id: 'a' }) + card({ id: 'c', classes: 'opacity-100' }));
      await freshInit();

      pageLoad();

      expect($('#a').classList.contains('opacity-0')).toBe(false);
      expect($('#a').classList.contains('opacity-100')).toBe(true);
      expect(instances()).toHaveLength(0);
    });

    it('observes every hidden card, and not one already shown', async () => {
      setupDom(card({ id: 'a' }) + card({ id: 'c', classes: 'opacity-100' }));
      await freshInit();

      pageLoad();

      expect(cardObserver().options).toEqual({
        threshold: 0.1,
        rootMargin: '200px',
      });
      expect(cardObserver().observed.map((e) => e.id)).toEqual(['a']);
    });

    it('reveals the cards that arrive together as one batch, then stops watching them', async () => {
      setupDom(card({ id: 'a' }) + card({ id: 'b' }) + card({ id: 'c' }));
      await freshInit();
      pageLoad();

      cardObserver().trigger([
        { isIntersecting: true, target: $('#a') },
        { isIntersecting: true, target: $('#b') },
        { isIntersecting: false, target: $('#c') },
      ]);

      for (const id of ['#a', '#b']) {
        expect($(id).classList.contains('opacity-100')).toBe(true);
        expect($(id).classList.contains('opacity-0')).toBe(false);
      }
      expect($('#a').style.getPropertyValue('--i')).toBe('0');
      expect($('#b').style.getPropertyValue('--i')).toBe('1');
      expect($('#c').classList.contains('opacity-0')).toBe(true);
      expect(cardObserver().unobserved.map((e) => e.id)).toEqual(['a', 'b']);
    });
  });

  describe('page-load: lazy images', () => {
    const lazyImages = (n: number) =>
      Array.from(
        { length: n },
        (_, i) => `<img data-src="/img-${i}.jpg" id="img-${i}">`
      ).join('');

    it('loads up to six lazy images straight away', async () => {
      setupDom(lazyImages(6));
      await freshInit();

      pageLoad();

      for (let i = 0; i < 6; i++) {
        const img = $<HTMLImageElement>(`#img-${i}`);
        expect(img.getAttribute('src')).toBe(`/img-${i}.jpg`);
        expect(img.hasAttribute('data-src')).toBe(false);
      }
      // No observer is needed for six or fewer.
      expect(instances()).toHaveLength(0);
    });

    it('with more than six, observes them and loads each as it nears the viewport', async () => {
      setupDom(lazyImages(7));
      await freshInit();

      pageLoad();

      expect(lazyObserver().observed).toHaveLength(7);
      expect($('#img-0').hasAttribute('src')).toBe(false);

      lazyObserver().trigger([
        { isIntersecting: false, target: $('#img-1') },
        { isIntersecting: true, target: $('#img-0') },
      ]);

      expect($('#img-0').getAttribute('src')).toBe('/img-0.jpg');
      expect($('#img-0').hasAttribute('data-src')).toBe(false);
      expect(lazyObserver().unobserved.map((e) => e.id)).toEqual(['img-0']);
      // The one that is not intersecting stays unloaded.
      expect($('#img-1').hasAttribute('src')).toBe(false);
    });

    it('leaves lazy images alone when IntersectionObserver is unavailable', async () => {
      delete (window as unknown as Record<string, unknown>)
        .IntersectionObserver;
      setupDom(lazyImages(2));
      await freshInit();

      expect(() => pageLoad()).not.toThrow();

      expect($('#img-0').hasAttribute('src')).toBe(false);
    });
  });

  describe('articleGridReady', () => {
    it('watches the hidden cards again after the filter coordinator swaps the grid', async () => {
      setupDom(card({ id: 'a' }));
      await freshInit();
      expect(instances()).toHaveLength(0);

      window.dispatchEvent(new Event('articleGridReady'));

      expect(cardObserver().observed.map((e) => e.id)).toEqual(['a']);
    });
  });

  describe('pageshow (back/forward cache)', () => {
    function pageShow(persisted: boolean): void {
      const event = new Event('pageshow') as PageTransitionEvent;
      Object.defineProperty(event, 'persisted', { value: persisted });
      window.dispatchEvent(event);
    }

    it('restored from the cache, shows hidden cards at once', async () => {
      setupDom(card({ id: 'a' }) + card({ id: 'c', classes: 'opacity-100' }));
      await freshInit();

      pageShow(true);

      expect($('#a').classList.contains('opacity-0')).toBe(false);
      expect($('#a').classList.contains('opacity-100')).toBe(true);
    });

    it('a normal page show changes nothing', async () => {
      setupDom(card({ id: 'a' }));
      await freshInit();

      pageShow(false);

      expect($('#a').classList.contains('opacity-0')).toBe(true);
    });
  });

  describe('lifecycle', () => {
    it('a page-load after a swap watches the cards of the new page', async () => {
      setupDom(card({ id: 'old' }));
      await freshInit();
      pageLoad();

      setupDom(card({ id: 'new' }));
      pageLoad();

      const latest = instances().filter(
        (i) => i.options.rootMargin === '200px'
      );
      expect(latest.at(-1)!.observed.map((e) => e.id)).toEqual(['new']);
    });
  });
});
