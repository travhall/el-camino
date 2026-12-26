/**
 * "Recently viewed": a photo tile with its label laid over it, cloned in the
 * browser from templates and filled from what this browser has seen.
 *
 * @vitest-environment node
 */
import { describe, it, expect } from 'vitest';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { Window } from 'happy-dom';
import RecentlyViewed from '@/components/RecentlyViewed.astro';
import { buildCard, isSoldOut, stockIds } from '@/scripts/recentlyViewedCards';
import type { RecentlyViewedItem } from '@/lib/product/recentlyViewed';

const item: RecentlyViewedItem = {
  id: 'BAG',
  variationId: 'BAG-v',
  title: 'Day Bag',
  brand: 'Acme',
  image: 'https://example.test/bag.jpg',
  price: 30,
  url: '/product/day-bag',
  timestamp: 0,
};

async function page() {
  const container = await AstroContainer.create();
  const window = new Window();
  window.document.body.innerHTML =
    await container.renderToString(RecentlyViewed);
  return window.document as unknown as Document;
}

const build = async (
  state: Parameters<typeof buildCard>[2],
  overrides: Partial<RecentlyViewedItem> = {}
) => buildCard(await page(), { ...item, ...overrides }, state);

describe('RecentlyViewed cards', () => {
  it('fills the tile with what was seen', async () => {
    const card = await build({ soldOut: false });
    const button = card.querySelector('button.quick-view-trigger')!;
    const img = card.querySelector('img')!;

    expect(card.className).toContain('snap-start');
    expect(card.querySelector('a')!.getAttribute('href')).toBe(item.url);
    expect(card.querySelector('h3')!.textContent!.trim()).toBe('Day Bag');
    expect(card.querySelector('.card-brand')!.textContent!.trim()).toBe('Acme');
    expect(card.querySelector('.card-price span')!.textContent!.trim()).toBe(
      '$30.00'
    );
    expect(button.getAttribute('data-product-id')).toBe('BAG');
    expect(button.getAttribute('data-variation-id')).toBe('BAG-v');
    expect(button.getAttribute('aria-label')).toBe('Quick view Day Bag');
    expect(img.getAttribute('src')).toContain('bag.jpg');
    expect(img.getAttribute('alt')).toBe(
      'Acme Day Bag, priced at $30.00, in stock'
    );
  });

  // An icon is drawn once on a page and pointed at after that. Drawn first
  // inside a template, which the page never shows, every copy comes up blank.
  it('draws its icons outside the templates', async () => {
    const document = await page();

    for (const name of ['peek', 'notify']) {
      expect(document.querySelector(`symbol[id$="${name}"]`)).not.toBeNull();
    }
  });

  it('lays the label over the photo, 4px in from the edges', async () => {
    const card = await build({ soldOut: false });
    const label = card.querySelector('.tile-label')!;
    const button = card.querySelector('button.quick-view-trigger')!;

    expect(card.querySelector('.product-tile')!.className).toContain(
      'aspect-[4/5]'
    );
    for (const name of ['absolute', 'inset-x-1', 'bottom-1']) {
      expect(label.className).toContain(name);
    }
    expect(button.className).toContain('top-1 right-1');
  });

  // As wide as the cards in "More in" above, so the two rows line up. That is
  // past the width where a card drops to the icon, so the tile asks for it.
  it('is as wide as the row above, and keeps the icon button', async () => {
    const card = await build({ soldOut: false });
    const button = card.querySelector('button.quick-view-trigger')!;

    expect(card.className).toContain('w-[min(280px,78vw)]');
    expect(button.querySelector('.action-label')!.className).toBe(
      'action-label hidden'
    );
    expect(button.className).toContain('w-[34px]');
    expect(button.className).not.toContain('px-2.5');
  });

  it('gives the name two lines at 14px, used or not', async () => {
    const card = await build({ soldOut: false });
    const name = card.querySelector('h3')!.className;

    for (const expected of ['text-sm', 'line-clamp-2', 'min-h-[2lh]']) {
      expect(name).toContain(expected);
    }
  });

  it('has no badge or old price at full price', async () => {
    const card = await build({ soldOut: false });

    expect(card.querySelector('.card-badge')).toBeNull();
    expect(card.querySelector('.card-price s')).toBeNull();
    expect(card.querySelector('[id]')).toBeNull();
  });

  it('offers to notify when out of stock', async () => {
    const card = await build({ soldOut: true });

    expect(card.querySelector('.card-badge')!.textContent!.trim()).toBe(
      'Out of Stock'
    );
    expect(card.querySelector('img')!.getAttribute('alt')).toContain(
      'currently out of stock'
    );
    expect(
      card
        .querySelector('button.quick-view-trigger')!
        .getAttribute('aria-label')
    ).toBe('Notify me when Day Bag is back');
  });

  it('shows the sale price, the old one and the discount', async () => {
    const card = await build({
      soldOut: false,
      sale: { originalPrice: 30, salePrice: 24, discountPercent: 20 },
    });

    expect(card.querySelector('.card-badge')!.textContent!.trim()).toBe(
      '20% Off'
    );
    expect(card.querySelector('.card-price span')!.textContent!.trim()).toBe(
      '$24.00'
    );
    expect(card.querySelector('.card-price s')!.textContent!.trim()).toBe(
      '$30.00'
    );
  });

  // The label covers the bottom of the tile, so the logo sits above it.
  it('stands the logo clear of the label when there is no photo', async () => {
    const card = await build({ soldOut: false }, { image: '' });
    const img = card.querySelector('img')!.className;

    expect(img).toContain('object-contain');
    expect(img).toContain('pb-28');
  });

  it('keeps the brand line when there is none, so labels match', async () => {
    const card = await build({ soldOut: false }, { brand: undefined });
    const brand = card.querySelector('.card-brand')!;

    expect(brand.textContent!.trim()).toBe('');
    expect(brand.className).toContain('min-h-[1lh]');
  });
});

describe('RecentlyViewed stock', () => {
  it('asks about every size it knows of', () => {
    expect(
      stockIds([
        { ...item, variationIds: ['s', 'm'] },
        item,
        { ...item, variationId: 'gift', isGiftCard: true },
      ])
    ).toEqual(['s', 'm', 'BAG-v']);
  });

  it('is sold out only when every size is', () => {
    const sizes = { ...item, variationIds: ['s', 'm'] };

    expect(isSoldOut(sizes, { s: false, m: true })).toBe(false);
    expect(isSoldOut(sizes, { s: false, m: false })).toBe(true);
    // Stock that could not be read claims nothing.
    expect(isSoldOut(sizes, {})).toBe(false);
    expect(isSoldOut({ ...item, isGiftCard: true }, { 'BAG-v': false })).toBe(
      false
    );
  });
});
