/**
 * Render tests for RelatedProducts, the "More in" row on a product page.
 *
 * @vitest-environment node
 */
import { describe, it, expect, vi } from 'vitest';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { Window } from 'happy-dom';
import RelatedProducts from '@/components/RelatedProducts.astro';
import type { Product } from '@/lib/square/types';

vi.mock('@/lib/square/batchInventory', () => ({
  batchInventoryService: {
    getBatchInventoryStatus: vi.fn(
      async () => new Map([['bag-v', { isOutOfStock: true }]])
    ),
  },
}));

const product = (id: string) =>
  ({
    id,
    variationId: `${id}-v`,
    title: id,
    brand: 'Acme',
    price: 30,
    url: `/product/${id}`,
    image: '',
  }) as Product;

async function render(
  ids = ['cap', 'bag', 'tee', 'hat', 'sock'],
  extra: Record<string, string> = {}
) {
  const container = await AstroContainer.create();
  const html = await container.renderToString(RelatedProducts, {
    props: {
      products: ids.map(product),
      title: 'More from Acme',
      seeAll: { href: '/shop/all', label: 'See all from Acme' },
      ...extra,
    },
  });
  const window = new Window();
  window.document.body.innerHTML = html;
  return window.document;
}

describe('RelatedProducts', () => {
  it('holds ten', async () => {
    const page = await render(Array.from({ length: 12 }, (_, i) => `p${i}`));

    expect(page.querySelectorAll('.product-card')).toHaveLength(10);
  });

  it('can sit on a page beside another row, with its own names', async () => {
    const page = await render(undefined, {
      id: 'brand-products',
      items: 'Acme products',
    });

    expect(page.querySelector('#brand-products-viewport')).not.toBeNull();
    expect(page.querySelector('#brand-products-title')).not.toBeNull();
    expect(
      page.querySelector('[data-filmstrip-next]')!.getAttribute('aria-label')
    ).toBe('Next Acme products');
  });

  it('uses the shop card for each product in the row', async () => {
    const page = await render();
    const cards = page.querySelectorAll(
      '#related-products-viewport .product-card'
    );

    expect(cards).toHaveLength(5);
    for (const card of cards) {
      expect(card.parentElement!.className).toContain('snap-start');
      expect(card.querySelector('.card-price')).not.toBeNull();
      expect(card.querySelector('button.quick-view-trigger')).not.toBeNull();
    }
  });

  it('is headed by its title alone, with no label above it', async () => {
    const page = await render();
    const heading = page.querySelector('#related-products-title')!;

    expect(heading.textContent!.trim()).toBe('More from Acme');
    expect(heading.parentElement!.textContent!.trim()).toBe('More from Acme');
  });

  it('offers to notify for the sold-out one only', async () => {
    const page = await render();
    const labels = [...page.querySelectorAll('button.quick-view-trigger')].map(
      (button) => button.getAttribute('aria-label')
    );

    expect(labels.filter((label) => label!.startsWith('Notify'))).toEqual([
      'Notify me when bag is back',
    ]);
  });

  // The row is far down the page.
  it('leaves every photo to load when it is near', async () => {
    const page = await render();

    for (const img of page.querySelectorAll('.product-card img')) {
      expect(img.getAttribute('loading')).toBe('lazy');
    }
  });

  // Under the section's h2, and not more products for sale on this page.
  it('names cards as h3 and leaves them out of the page data', async () => {
    const page = await render();

    expect(page.querySelectorAll('.product-card h3')).toHaveLength(5);
    expect(page.querySelector('.product-card h2')).toBeNull();
    expect(page.querySelector('[itemscope], [itemprop]')).toBeNull();
  });

  it('draws the arrows and See all as cells split by 2px', async () => {
    const page = await render();
    const controls = page.querySelector('[data-filmstrip-controls]')!;
    const next = controls.querySelector('[data-filmstrip-next]')!.className;
    const seeAll = controls.previousElementSibling!.className;

    expect(controls.className).toContain('gap-0.5');
    expect(controls.parentElement!.className).toContain('gap-0.5');
    for (const cell of [next, seeAll]) {
      // As tall as the title bar, which stretches them, and its colour
      expect(cell).not.toMatch(/(^|\s)h-/);
      expect(cell).toContain('bg-(--surface-secondary)');
      expect(cell).not.toMatch(/(^|\s)(border|rounded)/);
    }
  });

  // The arrows and the header's See all start at the same width; the card at
  // the end of the row is for swiping.
  it('keeps the See all card for swiping only', async () => {
    for (const page of [await render(), await render(['cap'])]) {
      const row = page.querySelector('#related-products-viewport > div')!;
      // The arrows come last, at the right edge, where "Recently viewed" has
      // them too.
      const controls = page.querySelector('[data-filmstrip-controls]')!;
      expect(controls.nextElementSibling).toBeNull();
      const header = controls.previousElementSibling!;

      expect(row.lastElementChild!.getAttribute('href')).toBe('/shop/all');
      expect(row.lastElementChild!.className).toContain('md:hidden');
      expect(header.className).toContain('md:flex');
    }
  });
});
