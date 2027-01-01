/**
 * "Sold Out" is the shop's brown wherever it sits on a photo, not the error red
 * it used to be. Red is for something gone wrong.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const BADGES = [
  'src/components/ProductCard.astro',
  'src/components/RecentlyViewedTile.astro',
  'src/components/wordpress/blocks/BlogProductCard.astro',
  'src/lib/product/pdpUI.ts',
  'src/pages/product/[id].astro',
];

describe('Sold Out badge', () => {
  it.each(BADGES)('is brown in %s', (file) => {
    const source = readFileSync(file, 'utf8');

    expect(source).toContain('bg-elco-sweet-tea-700');
    expect(source).toContain('text-elco-beeswax-100');
    expect(source).not.toContain('bg-state-error-surface');
  });
});

// The quick view's was a different green from the cards'.
describe('Sale badge', () => {
  it.each(BADGES)('is the cards’ green in %s', (file) => {
    const source = readFileSync(file, 'utf8');

    expect(source).toContain('bg-elco-fig-leaf-600');
    expect(source).not.toContain('bg-state-success-surface');
  });
});

// Green is good news (sale, open, it worked), brown is "not right now" (sold
// out, closed). The cart, the shop-status badge and the toasts use the same two.
describe('Flags elsewhere', () => {
  it.each([
    'src/scripts/mini-cart-client.ts',
    'src/lib/cart/pageCards.ts',
    'src/lib/openStatus.ts',
    'src/components/Notification.astro',
    'src/lib/product/backInStockForm.ts',
  ])('uses the shop green, not the bright state green, in %s', (file) => {
    const source = readFileSync(file, 'utf8');

    expect(source).toContain('bg-elco-fig-leaf-600');
    expect(source).toContain('text-elco-beeswax-100');
    expect(source).not.toContain('bg-state-success-surface');
  });

  it('shows the shop as closed in the sold-out brown, never error red', () => {
    // The chip's classes live in openStatus.ts; the badge puts them on
    const source = [
      'src/lib/openStatus.ts',
      'src/components/OpenStatusBadge.astro',
    ]
      .map((file) => readFileSync(file, 'utf8'))
      .join('\n');

    expect(source).toContain('bg-elco-sweet-tea-700');
    expect(source).not.toContain('bg-state-error-surface');
    expect(source).not.toContain('rounded-full');
  });

  it.each([
    ...BADGES,
    'src/lib/openStatus.ts',
    'src/scripts/mini-cart-client.ts',
    'src/lib/cart/pageCards.ts',
  ])('has square corners in %s', (file) => {
    const rounded = readFileSync(file, 'utf8')
      .split('\n')
      .filter((line) => /fig-leaf-600|sweet-tea-700/.test(line))
      .filter((line) => /\brounded/.test(line));

    expect(rounded).toEqual([]);
  });
});
