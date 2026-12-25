/**
 * The info panel's sticky offset. Layout itself (that the panel scrolls with
 * the page) is checked in e2e/pdp-a11y.stub.spec.ts.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { stickColumn } from '../stickyColumn';

let wide: boolean;

let height: number;

function column(initial: number): HTMLElement {
  height = initial;
  const el = document.createElement('div');
  Object.defineProperty(el, 'offsetHeight', {
    get: () => height,
    configurable: true,
  });
  document.body.append(el);
  return el;
}

/** The content grows or shrinks: stands in for the ResizeObserver report. */
function resizeColumn(to: number): void {
  height = to;
  window.dispatchEvent(new Event('resize'));
}

function scrollPageTo(y: number): void {
  vi.stubGlobal('scrollY', y);
  window.dispatchEvent(new Event('scroll'));
}

beforeEach(() => {
  wide = true;
  vi.stubGlobal('scrollY', 0);
  vi.stubGlobal('innerHeight', 900);
  vi.stubGlobal('matchMedia', () => ({ matches: wide }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('stickColumn', () => {
  it('sticks a short column just under the header', () => {
    const el = column(700);

    stickColumn(el, () => 64);

    expect(el.style.top).toBe('64px');
  });

  it('lets a tall column scroll until its bottom is in view', () => {
    const el = column(1100);

    stickColumn(el, () => 64);

    expect(el.style.top).toBe('-200px');
  });

  it('sets no offset on a phone', () => {
    wide = false;
    const el = column(1100);

    stickColumn(el, () => 64);

    expect(el.style.top).toBe('');
  });

  it('stays where it is when its content grows, then scrolls to the rest', () => {
    const el = column(700);
    stickColumn(el, () => 64);
    scrollPageTo(1000);

    resizeColumn(1100);
    expect(el.style.top).toBe('64px');

    scrollPageTo(1100);
    expect(el.style.top).toBe('-36px');
    scrollPageTo(2000);
    expect(el.style.top).toBe('-200px');
  });

  it('comes back down as the page scrolls up', () => {
    const el = column(1100);
    stickColumn(el, () => 64);
    scrollPageTo(1000);

    scrollPageTo(950);
    expect(el.style.top).toBe('-150px');
    scrollPageTo(0);
    expect(el.style.top).toBe('64px');
  });

  it('does not jump when its content shrinks while it is scrolled', () => {
    const el = column(1100);
    stickColumn(el, () => 64);
    scrollPageTo(1000);

    resizeColumn(700);

    expect(el.style.top).toBe('-200px');
  });

  // e.g. closing a long row: what was cut off has to come back either way
  it('brings a shortened column back into view as the page scrolls down', () => {
    const el = column(1100);
    stickColumn(el, () => 64);
    scrollPageTo(1000);
    resizeColumn(700);

    scrollPageTo(1100);
    expect(el.style.top).toBe('-100px');
    scrollPageTo(1500);
    expect(el.style.top).toBe('64px');
  });

  it('notices the header changing height on its own', () => {
    const observed: Element[] = [];
    let report = () => {};
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          report = callback;
        }
        observe(target: Element) {
          observed.push(target);
        }
        disconnect() {}
      }
    );
    let header = 64;
    const banner = document.createElement('header');
    const el = column(700);
    stickColumn(el, () => header, banner);

    header = 112;
    report();

    expect(observed).toContain(banner);
    expect(el.style.top).toBe('112px');
  });

  it('follows the header when the header changes height', () => {
    let header = 64;
    const el = column(700);
    stickColumn(el, () => header);

    header = 80;
    window.dispatchEvent(new Event('resize'));

    expect(el.style.top).toBe('80px');
  });

  it('follows a window resize until cleaned up', () => {
    const el = column(700);
    const cleanup = stickColumn(el, () => 64);

    // The column is now taller than the window: scrolling reaches its bottom
    vi.stubGlobal('innerHeight', 600);
    window.dispatchEvent(new Event('resize'));
    scrollPageTo(500);
    expect(el.style.top).toBe('-100px');

    cleanup();
    vi.stubGlobal('innerHeight', 900);
    window.dispatchEvent(new Event('resize'));
    scrollPageTo(0);
    expect(el.style.top).toBe('-100px');
  });
});
