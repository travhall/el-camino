/**
 * The "Size Guide" button on apparel product pages. A module executes once per
 * document while the page under it is swapped by client-side navigation, so the
 * click is handled on `document`, not on the button (plan 235).
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';

const page = `
  <button type="button" data-size-guide
    aria-controls="size-guide-panel"><span>Size Guide</span></button>
  <details id="size-guide-panel"><summary tabindex="0">Size guide</summary>table</details>`;

const button = () => document.querySelector('button')!;
const block = () =>
  document.getElementById('size-guide-panel') as HTMLDetailsElement;
const scroll = vi.fn();

beforeEach(async () => {
  document.body.innerHTML = page;
  scroll.mockClear();
  Element.prototype.scrollIntoView = scroll;
  const { init } = await import('../size-guide-client');
  // Called by every product page's script tag; it must bind only once
  init();
  init();
});

describe('size guide link', () => {
  it('opens the block, brings it into view and moves focus to it', () => {
    button().querySelector('span')!.click();

    expect(block().open).toBe(true);
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(scroll).toHaveBeenCalledWith({ block: 'nearest' });
    expect(document.activeElement).toBe(block().querySelector('summary'));
  });

  it('leaves an open block open', () => {
    button().click();
    button().click();

    expect(block().open).toBe(true);
  });

  it('works on a page swapped in after it started', () => {
    vi.resetModules();
    document.body.innerHTML = page;

    button().click();

    expect(block().open).toBe(true);
  });
});
