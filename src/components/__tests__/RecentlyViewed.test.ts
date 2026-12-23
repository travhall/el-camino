/**
 * "Recently viewed": the shop card, cloned in the browser from templates and
 * filled from what this browser has seen.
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
  it('fills the shop card with what was seen', async () => {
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

  // Nothing wires a cloned card to the page's loading placeholder.
  it('shows the photo without waiting on a placeholder', async () => {
    const card = await build({ soldOut: false });
    const img = card.querySelector('img')!;

    expect(img.className).not.toContain('opacity-0');
    expect(img.hasAttribute('srcset')).toBe(false);
    expect(card.querySelector('source, .loading-skeleton, [id]')).toBeNull();
    expect(card.innerHTML).not.toContain('card.invalid');
  });

  it('offers to notify when sold out', async () => {
    const card = await build({ soldOut: true });

    expect(card.querySelector('.card-badge')!.textContent!.trim()).toBe(
      'Sold Out'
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

  it('leaves the brand line out when there is none', async () => {
    const card = await build({ soldOut: false }, { brand: undefined });

    expect(card.querySelector('.card-brand')).toBeNull();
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
