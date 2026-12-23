/**
 * Render tests for ProductCard (plan 262) via AstroContainer.
 *
 * @vitest-environment node
 */
import { describe, it, expect } from 'vitest';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { Window } from 'happy-dom';
import ProductCard from '@/components/ProductCard.astro';
import type { Product } from '@/lib/square/types';

const tee = {
  id: 'T',
  variationId: 'T-s',
  title: 'Truck Tee',
  brand: 'Bronze',
  price: 32,
  url: '/product/truck-tee',
  image: '',
} as Product;

async function render(props: Record<string, unknown>) {
  const container = await AstroContainer.create();
  const html = await container.renderToString(ProductCard, {
    props: { product: tee, ...props },
  });
  const window = new Window();
  window.document.body.innerHTML = html;
  return window.document.querySelector('.product-card')!;
}

const inStock = { soldOut: false, sizes: ['S', 'M', 'XL'] };

describe('ProductCard', () => {
  it('keeps Quick view beside the link, not inside it', async () => {
    const card = await render({ stock: inStock });
    const button = card.querySelector('button.quick-view-trigger')!;

    expect(card.querySelector('a button')).toBeNull();
    expect(button.getAttribute('type')).toBe('button');
    expect(button.getAttribute('data-product-id')).toBe('T');
    expect(button.getAttribute('data-variation-id')).toBe('T-s');
    expect(button.getAttribute('aria-label')).toBe('Quick view Truck Tee');
    expect(card.querySelector('a')!.getAttribute('href')).toBe(tee.url);
  });

  it('names the sizes in stock', async () => {
    const card = await render({ stock: inStock });
    expect(card.querySelector('.card-sizes')!.textContent).toBe('S · M · XL');
  });

  it('has no size line without sizes', async () => {
    const card = await render({ stock: { soldOut: false, sizes: [] } });
    expect(card.querySelector('.card-sizes')).toBeNull();
  });

  it('offers to notify when sold out', async () => {
    const card = await render({ stock: { soldOut: true, sizes: [] } });
    const button = card.querySelector('button.quick-view-trigger')!;

    expect(card.textContent).toContain('Sold Out');
    expect(button.textContent!.trim()).toBe('Notify me');
    expect(button.getAttribute('aria-label')).toBe(
      'Notify me when Truck Tee is back'
    );
  });

  // Fading the text took it to about 3:1 (Lighthouse on PR 101). The photo,
  // badge and Notify me say it is sold out; the words stay readable.
  it('greys sold-out words with a solid colour, not opacity', async () => {
    const card = await render({ stock: { soldOut: true, sizes: [] } });

    expect(card.querySelector('.opacity-60')).toBeNull();
    for (const id of ['product-title-T', 'product-price-T']) {
      expect(card.querySelector(`#${id}`)!.className).toContain(
        'text-(--content-meta)'
      );
    }
  });

  it('keeps the price once, and what filtering reads', async () => {
    const card = await render({ stock: inStock });
    expect(card.textContent!.match(/\$32/g)).toHaveLength(1);
    expect(card.getAttribute('data-id')).toBe('T');
    expect(card.getAttribute('data-title')).toBe('Truck Tee');
    expect(card.getAttribute('data-price')).toBe('32');
  });

  it('lays a wide card out in two columns', async () => {
    const narrow = await render({ stock: inStock });
    const wide = await render({ stock: inStock, wide: 'sm' });
    expect(narrow.querySelector('a')!.className).not.toContain(
      'sm:grid-cols-2'
    );
    expect(wide.querySelector('a')!.className).toContain('sm:grid-cols-2');
  });
});
