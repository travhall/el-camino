/**
 * The quick view's markup. Buying controls sit in the pinned footer, so they are
 * on screen whatever the panel's height; what you read sits above them.
 *
 * @vitest-environment node
 */
import { describe, it, expect } from 'vitest';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { Window } from 'happy-dom';
import QuickView from '@/components/QuickView.astro';

async function page() {
  const container = await AstroContainer.create();
  const window = new Window();
  window.document.body.innerHTML = await container.renderToString(QuickView);
  return window.document;
}

describe('QuickView markup', () => {
  it('is in the footer, where Add to Cart sits', async () => {
    const document = await page();
    const footer = document.querySelector('#quick-view-footer')!;

    expect(footer.querySelector('#qv-bis-section')).not.toBeNull();
    expect(footer.querySelector('#qv-atc-wrapper')).not.toBeNull();
    // Out of the way until the chosen size is sold out.
    expect(footer.querySelector('#qv-bis-section')!.className).toContain(
      'hidden'
    );
  });

  it('puts the field and button on one row, 2px apart', async () => {
    const document = await page();
    const email = document.querySelector('#qv-bis-email')!;
    const row = email.parentElement!;

    expect(row.className).toContain('flex gap-0.5');
    expect(row.querySelector('#qv-bis-submit')).not.toBeNull();
    expect(document.querySelector('label[for="qv-bis-email"]')!.id).toBe(
      'qv-bis-heading'
    );
  });

  it('still tells a screen reader which size it is for', async () => {
    const document = await page();

    // On the button, so the field's description stays the error alone.
    expect(
      document.querySelector('#qv-bis-submit')!.getAttribute('aria-describedby')
    ).toBe('qv-bis-label');
    expect(
      document.querySelector('#qv-bis-email')!.getAttribute('aria-describedby')
    ).toBe('qv-bis-email-error');
    expect(document.querySelector('#qv-bis-label')!.className).toContain(
      'sr-only'
    );
  });

  it('shows the form as soon as the choice is sold out, with no button first', async () => {
    const document = await page();

    expect(document.querySelector('#qv-bis-open')).toBeNull();
    expect(
      document.querySelector('#qv-bis-section #qv-bis-form')
    ).not.toBeNull();
    expect(
      document.querySelector('#qv-bis-section #qv-bis-success')
    ).not.toBeNull();
  });

  it('leaves one way to the product page, in the footer', async () => {
    const document = await page();

    expect(document.querySelector('#quick-view-details-link')).toBeNull();
    expect(
      document
        .querySelector('#quick-view-footer')!
        .querySelector('#quick-view-full-details')
    ).not.toBeNull();
  });

  it('writes the button in sentence case', async () => {
    const document = await page();

    expect(
      document.querySelector('#qv-bis-submit')!.getAttribute('data-bis-label')
    ).toBe('Notify me');
  });

  it('puts the stepper beside Add to Cart, with full details under them', async () => {
    const document = await page();
    const stepper = document.querySelector('#quick-view-quantity-section')!;
    const row = stepper.parentElement!;

    expect(document.querySelector('#quick-view-footer')!.contains(row)).toBe(
      true
    );
    expect(row.querySelector('#quick-view-add-to-cart')).not.toBeNull();
    expect(row.querySelector('#quick-view-full-details')).toBeNull();
    expect(row.nextElementSibling!.nextElementSibling!.id).toBe(
      'quick-view-full-details'
    );
  });

  it('draws the stepper as one outlined control', async () => {
    const document = await page();
    const group = document.querySelector(
      '#quick-view-quantity'
    )!.parentElement!;

    // The same soft outline as the link under it: full strength is stark at night
    expect(group.className).toContain('color-mix');
    expect(group.className).toContain('var(--surface-secondary)');
    expect(group.className).toContain('overflow-hidden');
    expect(group.className).not.toContain('gap-');
    for (const id of ['quick-view-decrease', 'quick-view-increase']) {
      const button = document.querySelector(`#${id}`)!;
      expect(button.className).toContain('bg-(--surface-tertiary)');
      expect(button.className).not.toContain('rounded');
    }
  });

  it('leaves the line above the footer to the grid, with no shadow', async () => {
    const document = await page();
    const footer = document.querySelector('#quick-view-footer')!;

    expect(footer.className).not.toContain('border');
    expect(footer.className).not.toContain('shadow');
    // Pulled up, it would cover the grid line that sets it off
    expect(footer.className).not.toContain('-mt-');
  });

  it('reads stock with the choices, above the footer', async () => {
    const document = await page();
    const product = document.querySelector('#quick-view-product')!;

    for (const id of [
      'quick-view-stock-row',
      'quick-view-sale-flag',
      'quick-view-out-flag',
      'quick-view-remaining-count',
      'quick-view-cart-quantity',
    ]) {
      expect(product.querySelector(`#${id}`), id).not.toBeNull();
    }
  });

  it('frames the photo square and keeps the thumbnail list out of sight', async () => {
    const document = await page();

    expect(
      document.querySelector('#quick-view-image-container')!.className
    ).toContain('aspect-square');
    expect(
      document.querySelector('#quick-view-thumbnails')!.parentElement!.className
    ).toContain('hidden');
    expect(document.querySelector('#quick-view-photo-count')).not.toBeNull();
  });
});
