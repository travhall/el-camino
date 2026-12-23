/**
 * A preload of the first product's original photo downloads it on top of the
 * resized copy the card really shows (Lighthouse on PR 101). The card already
 * loads that image eagerly, so the pages need no preload of their own.
 *
 * @vitest-environment node
 */
import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';

describe('shop listing pages', () => {
  it.each(['src/pages/shop/all.astro', 'src/pages/shop/sale.astro'])(
    '%s does not preload a product photo',
    (page) => {
      expect(readFileSync(page, 'utf8')).not.toMatch(/as=["']image["']/);
    }
  );
});
