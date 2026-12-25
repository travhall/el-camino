/**
 * The info panel's sticky offset. Layout itself (that the panel scrolls with
 * the page) is checked in e2e/pdp-a11y.stub.spec.ts.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { stickColumn } from '../stickyColumn';

let wide: boolean;

function column(height: number): HTMLElement {
  const el = document.createElement('div');
  Object.defineProperty(el, 'offsetHeight', {
    get: () => height,
    configurable: true,
  });
  document.body.append(el);
  return el;
}

beforeEach(() => {
  wide = true;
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

  it('follows a window resize until cleaned up', () => {
    const el = column(700);
    const cleanup = stickColumn(el, () => 64);

    vi.stubGlobal('innerHeight', 600);
    window.dispatchEvent(new Event('resize'));
    expect(el.style.top).toBe('-100px');

    cleanup();
    vi.stubGlobal('innerHeight', 900);
    window.dispatchEvent(new Event('resize'));
    expect(el.style.top).toBe('-100px');
  });
});
