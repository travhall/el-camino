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
