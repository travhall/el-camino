import { test, expect, type Page } from '@playwright/test';
import { SOURCE, TEE, DECK } from './fixtures/square-catalog.mjs';

/**
 * The related-products filmstrip on the PDP, against the real page and the
 * Square stub's catalog (see playwright.stub.config.ts and the "Related-products
 * cluster" in e2e/fixtures/square-catalog.mjs).
 *
 * Viewed from SOURCE (brand Acme, category Decks) there are two rows: "More
 * from Acme" (Trucks, Test Goods, Decks: one category at a time, its own last)
 * and a second row of everything else that relates: Zeta Wheels, then Zeta Deck.
 * Unrelated Hat (0) is in neither.
 *
 * Pins:
 * - the PDP uses the category-aware scorer (it was brand-only)
 * - "sold out" means every variation is, not just the default
 * - the section's heading and see-all link describe what's actually in it
 * - a mouse user can scroll the row (its scrollbar is hidden)
 */

const pdp = (product: { id: string }) => `/product/${product.id}`;

const strip = (page: Page) => page.locator('#related-products-viewport');
const brandStrip = (page: Page) => page.locator('#brand-products-viewport');
const cards = (page: Page) => strip(page).locator('a[href^="/product/"]');
const next = (page: Page) =>
  page.getByRole('button', { name: 'Next Acme products' });
const prev = (page: Page) =>
  page.getByRole('button', { name: 'Previous Acme products' });
const scrollLeft = (page: Page) =>
  brandStrip(page).evaluate((el) => (el as HTMLElement).scrollLeft);

async function open(page: Page, product: { id: string }) {
  await page.goto(pdp(product));
  await expect(page.locator('#add-to-cart-button')).toHaveAttribute(
    'data-add-to-cart-ready',
    'true'
  );
}

test.describe('Related products selection', () => {
  const hrefs = (row: ReturnType<typeof strip>) =>
    row
      .locator('.product-card a[href^="/product/"]')
      .evaluateAll((els) => els.map((e) => e.getAttribute('href')));

  test('the brand has its own row, above the rest', async ({ page }) => {
    await open(page, SOURCE);

    await expect(page.locator('#brand-products-title')).toHaveText(
      'More from Acme'
    );
    const brand = await hrefs(brandStrip(page));
    expect([...new Set(brand)].sort()).toEqual([
      '/product/acme-cap',
      '/product/acme-deck-two',
      '/product/acme-sticker',
      '/product/acme-trucks',
    ]);
    expect([...new Set(await hrefs(strip(page)))]).toEqual([
      '/product/zeta-wheels', // complementary category
      '/product/zeta-deck', // same category
    ]);
    await expect(page.locator('a[href="/product/unrelated-hat"]')).toHaveCount(
      0
    );
    const rows = page.locator('section.related-products h2');
    await expect(rows).toHaveText(['More from Acme', 'You Might Also Like']);
    await expect(
      page.getByRole('link', { name: 'See all from Acme' })
    ).toHaveAttribute('href', '/shop/all?brands=Acme');
  });

  test('a product with no brand still gets related products from its category', async ({
    page,
  }) => {
    await open(page, TEE); // no brand; category Test Goods

    // Before, no brand meant no section at all
    const hrefs = await cards(page).evaluateAll((els) =>
      els.map((e) => e.getAttribute('href'))
    );
    expect(hrefs).toHaveLength(3);
    await expect(brandStrip(page)).toHaveCount(0);
    expect(hrefs).toEqual(
      expect.arrayContaining([
        '/product/acme-sticker',
        '/product/acme-cap',
        '/product/unrelated-hat',
      ])
    );
  });

  test('shows no section when nothing relates', async ({ page }) => {
    await open(page, DECK); // no brand, no category

    await expect(page.locator('section.related-products')).toHaveCount(0);
  });
});

test.describe('Related products sold-out labels', () => {
  const card = (page: Page, slug: string) =>
    page.locator('.related-products .product-card', {
      has: page.locator(`a[href="/product/${slug}"]`),
    });

  test('a product is sold out only when every variation is', async ({
    page,
  }) => {
    await open(page, SOURCE);

    // Both sizes of Acme Deck Two are out
    await expect(card(page, 'acme-deck-two')).toContainText('Out of Stock');
    // Zeta Deck's default size is out but 8.25 is in stock: still buyable
    await expect(card(page, 'zeta-deck')).not.toContainText('Out of Stock');
    await expect(card(page, 'acme-trucks')).not.toContainText('Out of Stock');
  });
});

test.describe('Related products Quick view', () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test('opens from the row, for that product', async ({ page }) => {
    await open(page, SOURCE);

    await brandStrip(page)
      .locator('.product-card', {
        has: page.locator('a[href="/product/acme-trucks"]'),
      })
      .locator('button.quick-view-trigger[data-product-id]')
      .click();

    await expect(page.locator('#quick-view-product')).toBeVisible();
    await expect(page.locator('#quick-view-panel')).toContainText(
      'Acme Trucks'
    );
  });
});

test.describe('Related products heading and see-all link', () => {
  test('a mixed result gets the neutral heading and links to the whole shop', async ({
    page,
  }) => {
    await open(page, SOURCE);

    await expect(page.locator('#related-products-title')).toHaveText(
      'You Might Also Like'
    );
    // The row is a named region, named by that heading
    await expect(
      page.getByRole('region', { name: 'You Might Also Like' })
    ).toBeVisible();
    // One See all at a time: beside the arrows, or the card a swipe ends on
    const seeAll = page.getByRole('link', { name: 'See all products' });
    await expect(seeAll).toHaveCount(1);
    await expect(seeAll).toHaveAttribute('href', '/shop/all');
    await expect(strip(page).locator(seeAll)).toHaveCount(0);

    await page.setViewportSize({ width: 375, height: 800 });
    await expect(seeAll).toHaveCount(1);
    await expect(
      strip(page).getByRole('link', { name: 'See all products' })
    ).toBeVisible();
  });

  test('a result that is all in the source category says so and links to it', async ({
    page,
  }) => {
    await open(page, TEE);

    await expect(page.locator('#related-products-title')).toHaveText(
      'More in Test Goods'
    );
    await expect(
      page.getByRole('link', { name: 'See all Test Goods' })
    ).toHaveAttribute('href', '/category/test-goods');
  });
});

test.describe('Related products scrolling (desktop)', () => {
  test.use({ viewport: { width: 900, height: 900 } });

  test('the row and its title bar run 4px off the edges, like the grid above', async ({
    page,
  }) => {
    await open(page, SOURCE);
    const width = await page.evaluate(
      () => document.documentElement.clientWidth
    );

    const section = (await page
      .locator('section.related-products')
      .first()
      .boundingBox())!;
    expect(section.x).toBe(4);
    expect(section.width).toBe(width - 8);
    const first = (await brandStrip(page)
      .locator('.product-card')
      .first()
      .boundingBox())!;
    expect(first.x).toBe(4);
    // The arrows fill the bar's height
    const arrow = (await next(page).boundingBox())!;
    expect(arrow.height).toBeGreaterThanOrEqual(56);
    expect(arrow.x + arrow.width).toBeCloseTo(width - 4, 0);
  });

  test('the arrows scroll the row, starting with only "next" available', async ({
    page,
  }) => {
    await open(page, SOURCE);

    await expect(next(page)).toBeVisible();
    await expect(prev(page)).toBeVisible();
    await expect(prev(page)).toHaveAttribute('aria-disabled', 'true');
    await expect(next(page)).toHaveAttribute('aria-disabled', 'false');
    expect(await scrollLeft(page)).toBe(0);

    await next(page).click();

    await expect.poll(() => scrollLeft(page)).toBeGreaterThan(100);
    await expect(prev(page)).toHaveAttribute('aria-disabled', 'false');
  });

  test('reach the end, then "next" is spent and "previous" scrolls back', async ({
    page,
  }) => {
    await open(page, SOURCE);

    for (let i = 0; i < 6; i++) {
      if ((await next(page).getAttribute('aria-disabled')) === 'true') break;
      await next(page).click();
      await page.waitForTimeout(450); // smooth scroll
    }
    await expect(next(page)).toHaveAttribute('aria-disabled', 'true');
    const atEnd = await scrollLeft(page);

    await prev(page).click();

    await expect.poll(() => scrollLeft(page)).toBeLessThan(atEnd);
  });

  test('keep keyboard focus on "next" when it reaches the end', async ({
    page,
  }) => {
    await open(page, SOURCE);
    await next(page).focus();

    for (let i = 0; i < 6; i++) {
      if ((await next(page).getAttribute('aria-disabled')) === 'true') break;
      await page.keyboard.press('Enter');
      await page.waitForTimeout(450);
    }

    await expect(next(page)).toHaveAttribute('aria-disabled', 'true');
    await expect(next(page)).toBeFocused();
  });

  test('are tied to the row they scroll', async ({ page }) => {
    await open(page, SOURCE);

    await expect(next(page)).toHaveAttribute(
      'aria-controls',
      'brand-products-viewport'
    );
    await expect(prev(page)).toHaveAttribute(
      'aria-controls',
      'brand-products-viewport'
    );
  });
});

test.describe('Related products scrolling (other widths)', () => {
  test('are hidden on a phone, where the row is swiped', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await open(page, SOURCE);

    await expect(next(page)).toBeHidden();
    await expect(prev(page)).toBeHidden();
  });

  test('are hidden when everything already fits', async ({ page }) => {
    await page.setViewportSize({ width: 2600, height: 1000 });
    await open(page, SOURCE);

    const controls = page
      .locator('.related-products [data-filmstrip-controls]')
      .first();
    await expect(controls).toHaveAttribute('data-overflow', 'false');
    await expect(next(page)).toBeHidden();
  });

  test('appear when the window is narrowed so it no longer fits', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 2600, height: 1000 });
    await open(page, SOURCE);
    await expect(next(page)).toBeHidden();

    await page.setViewportSize({ width: 900, height: 900 });

    await expect(next(page)).toBeVisible();
  });
});
