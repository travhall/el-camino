/**
 * Render tests for ProductGrid's entrance markup via AstroContainer.
 *
 * @vitest-environment node
 */
import { describe, it, expect, vi } from 'vitest';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { Window } from 'happy-dom';
import ProductGrid from '@/components/ProductGrid.astro';
import type { Product } from '@/lib/square/types';

// First render compiles the grid and its cards, slow under full-suite load.
vi.setConfig({ testTimeout: 20_000 });

const products = Array.from(
  { length: 20 },
  (_, i) =>
    ({
      id: `P${i}`,
      variationId: `P${i}-v`,
      title: `Product ${i}`,
      brand: 'Bronze',
      price: 32,
      url: `/product/p${i}`,
      image: '',
    }) as Product
);

async function render(props: Record<string, unknown> = {}) {
  const container = await AstroContainer.create();
  const html = await container.renderToString(ProductGrid, {
    props: { products, skipInventoryCheck: true, ...props },
  });
  const window = new Window();
  window.document.body.innerHTML = html;
  return window.document;
}

describe('ProductGrid entrance markup', () => {
  it('gives each shown card its place, and leaves the rest hidden', async () => {
    const cards = (await render()).querySelectorAll('.product-card-wrapper');

    expect(cards[0].getAttribute('style')).toBe('--i: 0');
    expect(cards[15].getAttribute('style')).toBe('--i: 15');
    expect(cards[15].classList.contains('opacity-100')).toBe(true);
    expect(cards[16].getAttribute('style')).toBe('display: none;');
    expect(cards[16].classList.contains('opacity-0')).toBe(true);
  });

  it('counts places among the cards a filter leaves showing', async () => {
    const cards = (
      await render({ filteredIds: ['P5', 'P9'] })
    ).querySelectorAll('.product-card-wrapper.opacity-100');

    expect([...cards].map((c) => c.getAttribute('style'))).toEqual([
      '--i: 0',
      '--i: 1',
    ]);
  });

  it('animates no more than a first screenful of a long filtered page', async () => {
    const all = products.map((p) => p.id);
    const cards = (await render({ filteredIds: all })).querySelectorAll(
      '.product-card-wrapper'
    );

    expect(cards[15].getAttribute('style')).toBe('--i: 15');
    expect(cards[16].classList.contains('opacity-100')).toBe(true);
    expect(cards[16].getAttribute('style') ?? '').not.toContain('--i');
  });

  it('tells the entrance how many cards sit in a row at each width', async () => {
    const classes = (await render()).getElementById(
      'filterable-product-grid'
    )!.className;

    for (const token of [
      '[--cols:1]',
      'sm:[--cols:2]',
      'lg:[--cols:3]',
      'xl:[--cols:4]',
      '2xl:[--cols:5]',
    ]) {
      expect(classes.split(/\s+/)).toContain(token);
    }
  });
});
