/**
 * Render tests for ProductCard (plan 262) via AstroContainer.
 *
 * @vitest-environment node
 */
import { describe, it, expect } from 'vitest';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { Window } from 'happy-dom';
import ProductCard from '@/components/ProductCard.astro';
import { productCardPreload } from '@/lib/image/productCard';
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
  describe('photo loading', () => {
    const image =
      'https://items-images-production.s3.us-west-2.amazonaws.com/files/abc/original.jpeg';
    const img = async (props: Record<string, unknown>) =>
      (await render({ product: { ...tee, image }, ...props })).querySelector(
        'picture img'
      )!;

    it('asks for what the listing preloads', async () => {
      const photo = await img({ priority: true });
      const preload = productCardPreload(image);

      expect(photo.getAttribute('srcset')).toBe(preload.imagesrcset);
      expect(photo.getAttribute('sizes')).toBe(preload.imagesizes);
    });

    it.each([
      ['a leading card', { priority: true, index: 4 }, 'eager', 'high'],
      ['a later card', { priority: false, index: 0 }, 'lazy', 'auto'],
      ['the first card of a plain list', { index: 0 }, 'eager', 'high'],
      ['a card below the fold', { index: 2 }, 'lazy', 'auto'],
    ])('loads %s accordingly', async (_name, props, loading, priority) => {
      const photo = await img(props);

      expect(photo.getAttribute('loading')).toBe(loading);
      expect(photo.getAttribute('fetchpriority')).toBe(priority);
    });

    it('fades in from just above zero, and drops that once loaded', async () => {
      // Chrome counts the photo as painted from the start of the fade. The start
      // class is removed on load so it cannot win over the loaded one.
      const photo = await img({});
      const classes = photo.getAttribute('class')!.split(/\s+/);

      expect(classes).toContain('opacity-[0.001]');
      expect(classes).not.toContain('opacity-0');
      expect(photo.getAttribute('data-shimmer-load-remove')).toBe(
        'opacity-[0.001]'
      );
      expect(photo.getAttribute('data-shimmer-error-remove')).toBe(
        'opacity-[0.001]'
      );
    });
  });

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

  it('offers to notify when out of stock', async () => {
    const card = await render({ stock: { soldOut: true, sizes: [] } });
    const button = card.querySelector('button.quick-view-trigger')!;

    expect(card.textContent).toContain('Out of Stock');
    expect(card.querySelector('img')!.getAttribute('alt')).toContain(
      'currently out of stock'
    );
    expect(button.querySelector('.action-label')!.textContent).toBe(
      'Notify me'
    );
    expect(button.querySelector('[data-icon="notify"]')).not.toBeNull();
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

  it('puts the price on one side of a row and the action on the other', async () => {
    const card = await render({ stock: inStock });
    const foot = card.querySelector('.card-foot')!;

    expect(foot.className).toContain('justify-between');
    expect(foot.querySelector('#product-price-T')).not.toBeNull();
    expect(foot.lastElementChild!.matches('button.quick-view-trigger')).toBe(
      true
    );
  });

  it('opens the product page from anywhere but the action', async () => {
    const card = await render({ stock: inStock });
    const link = card.querySelector('a')!.className;
    const action = card.querySelector('button.quick-view-trigger')!.className;

    expect(link).toContain('after:inset-0');
    expect(link).not.toContain('max-sm:after');
    // Above the link's cover, so the action is still pressed itself.
    expect(link).toContain('after:z-[1]');
    expect(action).toContain('z-[2]');
  });

  it('keeps the action quiet: its own mark, site type, sentence case', async () => {
    const card = await render({ stock: inStock });
    const button = card.querySelector('button.quick-view-trigger')!;

    expect(button.querySelector('[data-icon="peek"]')).not.toBeNull();
    expect(button.querySelector('.action-label')!.textContent).toBe(
      'Quick view'
    );
    expect(button.className).toContain('text-sm');
    expect(button.className).not.toContain('font-semibold');
    expect(button.className).not.toContain('uppercase');
    // Filled in the button's colour only on hover, never at rest
    expect(button.classList).not.toContain('bg-(--ui-button-surface)');
    expect(button.classList).toContain('hover:bg-(--ui-button-surface)');
  });

  // The size of the "See all products in ..." button above a category grid,
  // with a tap area that still reaches 44px.
  it('draws the action small and keeps it easy to tap', async () => {
    const card = await render({ stock: inStock });
    const action = card.querySelector('button.quick-view-trigger')!.className;

    expect(action).toContain('h-[34px]');
    // 9 + the 16px icon + 9: a square at rest
    expect(action).toContain('px-[9px]');
    expect(action).toContain('min-w-[34px]');
    expect(action).toContain('after:-top-2.5');
    expect(action).not.toContain('min-h-11');
  });

  // Shop grid cards run 241 to 251px wide. A worded button there left no room
  // for the old price, so sale items showed none.
  it('keeps only the icon at rest, and the old price with it', async () => {
    const card = await render({
      stock: inStock,
      product: {
        ...tee,
        variations: [
          {
            variationId: tee.variationId,
            saleInfo: {
              originalPrice: 40,
              salePrice: 32,
              discountPercent: 20,
            },
          },
        ],
      },
    });
    const button = card.querySelector('button.quick-view-trigger')!;

    const slot =
      button.querySelector('.action-label')!.parentElement!.parentElement!
        .className;
    expect(slot).toContain('grid-cols-[0fr]');
    expect(slot).toContain('group-hover:grid-cols-[1fr]');
    expect(slot).toContain('group-has-[:focus-visible]:grid-cols-[1fr]');
    expect(card.querySelector('.card-price s')!.className).not.toContain(
      'hidden'
    );
  });

  it('gives the words and price room from the card edges', async () => {
    const card = await render({ stock: inStock });
    const words = card.querySelector('h2')!.parentElement!.className;

    expect(words).toContain('px-2 pt-3 pb-3');
    expect(card.querySelector('.card-price')!.className).toContain('px-3');
  });

  // The 4px lines the homepage tiles make: words from price row, price from
  // action. The page shows through, so each cell carries the card colour.
  it('splits the price row off, and the price from the action', async () => {
    const card = await render({ stock: inStock });
    const words = card.querySelector('h2')!.parentElement!.className;
    const foot = card.querySelector('.card-foot')!.className;
    const price = card.querySelector('.card-price')!.className;

    expect(card.className).toContain('gap-1');
    expect(card.className).not.toContain('bg-(--ui-card-surface)');
    expect(foot).toContain('gap-1');
    expect(words).toContain('bg-(--ui-card-surface)');
    expect(price).toContain('bg-(--ui-card-surface)');
    expect(price).toContain('grow');
    // The hover colour is the page's own, so it would rub the lines out.
    expect(card.innerHTML).not.toContain('--ui-card-surface-hover');
  });

  // A wide card's row lies over the words column, so it paints its own lines.
  it('draws the same lines on a wide card', async () => {
    for (const wide of ['sm', 'lg']) {
      const card = await render({ stock: inStock, wide });
      const foot = card.querySelector('.card-foot')!.className;

      expect(foot).toContain(`${wide}:pt-1`);
      expect(foot).toContain(`${wide}:bg-(--surface-primary)`);
    }
  });

  // A cell of its own, told apart from the price by the 4px line alone.
  it('draws Notify me with no border', async () => {
    const card = await render({ stock: { soldOut: true, sizes: [] } });
    const action = card.querySelector('button.quick-view-trigger')!.className;

    expect(action).not.toMatch(/(^|\s)border(-|\s|$)/);
    expect(action).toContain('bg-(--ui-card-surface)');
  });
});
