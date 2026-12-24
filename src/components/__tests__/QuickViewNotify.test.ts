/**
 * The quick view's notify form sits in the pinned footer, so it is on screen
 * whatever the panel's height. Under the photo it was out of sight.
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

describe('QuickView notify form', () => {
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

  it('offers a button first, with the form folded behind it', async () => {
    const document = await page();
    const section = document.querySelector('#qv-bis-section')!;
    const open = section.querySelector('#qv-bis-open')!;
    const panel = section.querySelector('#qv-bis-panel')!;

    expect(open.textContent!.trim()).toBe('Notify me when it’s back');
    // Hidden by its wrapper: the button's own display style beats `hidden`.
    expect(open.parentElement!.id).toBe('qv-bis-open-wrapper');
    // The same size as Add to Cart, whose place it takes.
    expect(open.className).toContain('w-full min-h-11');
    expect(panel.className).toContain('hidden');
    expect(panel.querySelector('#qv-bis-form')).not.toBeNull();
    expect(panel.querySelector('#qv-bis-success')).not.toBeNull();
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
});
