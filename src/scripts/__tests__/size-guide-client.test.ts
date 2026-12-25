/**
 * The "Size Guide" button on apparel product pages. A module executes once per
 * document while the page under it is swapped by client-side navigation, so the
 * click is handled on `document`, not on the button (plan 235).
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';

const page = `
  <button type="button" data-size-guide aria-expanded="false"
    aria-controls="size-guide-panel"><span>Size Guide</span></button>
  <div id="size-guide-panel" hidden>table</div>`;

const button = () => document.querySelector('button')!;
const panel = () => document.getElementById('size-guide-panel')!;

beforeEach(async () => {
  document.body.innerHTML = page;
  const { init } = await import('../size-guide-client');
  // Called by every product page's script tag; it must bind only once
  init();
  init();
});

describe('size guide toggle', () => {
  it('opens and closes the table and says which it is', () => {
    button().querySelector('span')!.click();
    expect(panel().hidden).toBe(false);
    expect(button().getAttribute('aria-expanded')).toBe('true');

    button().click();
    expect(panel().hidden).toBe(true);
    expect(button().getAttribute('aria-expanded')).toBe('false');
  });

  it('works on a page swapped in after it started', () => {
    vi.resetModules();
    document.body.innerHTML = page;

    button().click();

    expect(panel().hidden).toBe(false);
  });
});
