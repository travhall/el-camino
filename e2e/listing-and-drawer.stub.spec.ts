import { test, expect, type Page, type Locator } from '@playwright/test';
import { TEE } from './fixtures/square-catalog.mjs';

/**
 * The look of the listing filters, the card's quiet action and the Quick view
 * drawer, against the real pages and the Square stub's catalog.
 *
 * Pins the spacing rule (4px between separate blocks, 2px between the parts of
 * one block) and the pieces that have to match the product page.
 */

test.use({ viewport: { width: 1280, height: 900 } });

/** What a colour token paints as, in the page's current theme. */
const token = (page: Page, name: string) =>
  page.evaluate((name) => {
    const probe = document.createElement('div');
    probe.style.background = `var(${name})`;
    document.body.append(probe);
    const colour = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return colour;
  }, name);

const css = (locator: Locator, property: string) =>
  locator.evaluate(
    (el, property) => getComputedStyle(el).getPropertyValue(property),
    property
  );

const box = async (locator: Locator) => (await locator.boundingBox())!;

test.describe('Listing filters', () => {
  test('sections are 4px apart and an open heading keeps a 4px line', async ({
    page,
  }) => {
    await page.goto('/shop/all');
    const sections = page.locator('#filter-form > .lf-section');
    const heads = page.locator('#filter-form .lf-head');
    const open = page.locator('#filter-form .lf-head[aria-expanded="true"]');
    const shut = page.locator('#filter-form .lf-head[aria-expanded="false"]');
    await expect(heads.first()).toBeVisible();

    const first = await box(sections.nth(0));
    const second = await box(sections.nth(1));
    expect(Math.round(second.y - (first.y + first.height))).toBe(4);

    // The line is drawn, so rows scrolling under the heading are cut by it
    await expect(open.first()).toHaveCSS('border-bottom-width', '4px');
    await expect(open.first()).toHaveCSS(
      'border-bottom-color',
      await token(page, '--border-secondary')
    );
    await expect(shut.first()).toHaveCSS('border-bottom-width', '0px');
  });

  test('rows are 4px apart and hover like the product page', async ({
    page,
  }) => {
    await page.goto('/shop/all');
    const rows = page
      .locator('#filter-form .lf-list')
      .first()
      .locator('.lf-opt');
    const first = await box(rows.nth(0));
    const second = await box(rows.nth(1));
    expect(Math.round(second.y - (first.y + first.height))).toBe(4);
    await expect(page.locator('#filter-form .lf-toggles')).toHaveCSS(
      'row-gap',
      '4px'
    );
    // Sort, then the switches: the same 4px as between any two blocks
    const last = await box(page.locator('#filter-form > .lf-section').last());
    const toggles = await box(page.locator('#filter-form .lf-toggles'));
    expect(Math.round(toggles.y - (last.y + last.height))).toBe(4);

    const hover = await token(page, '--surface-tertiary');
    await rows.nth(1).hover();
    await expect(rows.nth(1)).toHaveCSS('background-color', hover);
    const toggle = page.locator('#filter-form .lf-toggles .lf-opt').first();
    await toggle.hover();
    await expect(toggle).toHaveCSS('background-color', hover);
  });
});

test.describe('Listing grid', () => {
  for (const width of [1100, 1280, 1600]) {
    test(`at ${width}px the filter column is as wide as a card`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/shop/all');
      const rail = await box(page.locator('[data-rail]'));
      const card = await box(
        page.locator('#filterable-product-grid .product-card-wrapper').first()
      );
      expect(Math.abs(rail.width - card.width)).toBeLessThan(1);
    });
  }

  test('cards are 4px apart, across and down', async ({ page }) => {
    await page.goto('/shop/all');
    const grid = page.locator('#filterable-product-grid');
    await expect(grid).toHaveCSS('column-gap', '4px');
    await expect(grid).toHaveCSS('row-gap', '4px');
  });

  test('a card frames its photo in its own colour, 4px', async ({ page }) => {
    await page.goto('/shop/all');
    const card = page
      .locator('#filterable-product-grid .product-card')
      .filter({ has: page.locator('.card-sizes') })
      .first();
    const link = card.locator('a').first();
    const outer = await box(link);
    const photo = await box(link.locator('.aspect-square'));
    expect(Math.round(photo.x - outer.x)).toBe(4);
    expect(Math.round(photo.y - outer.y)).toBe(4);
    expect(Math.round(outer.x + outer.width - (photo.x + photo.width))).toBe(4);

    // The words start where the price does
    const name = await box(card.locator('h2'));
    const price = await box(card.locator('.card-price span').first());
    expect(Math.round(name.x - price.x)).toBe(0);

    await page.mouse.move(0, 0);
    await expect(link).toHaveCSS(
      'background-color',
      await token(page, '--ui-card-surface')
    );
    await link.hover();
    await expect(link).toHaveCSS(
      'background-color',
      await token(page, '--surface-primary')
    );
  });

  test('a long brand list ends on a whole row', async ({ page }) => {
    await page.goto('/shop/all');
    const list = page.locator('#filter-form .lf-brand .lf-list');
    await expect(list).toBeVisible();
    await list.evaluate((el) => {
      const row = el.querySelector('.lf-opt')!;
      for (let i = 0; i < 30; i++) el.append(row.cloneNode(true));
    });
    for (const height of [860, 871, 889]) {
      await page.setViewportSize({ width: 1280, height });
      await expect
        .poll(() =>
          list.evaluate((el) => {
            const end = el.getBoundingClientRect().bottom;
            const gaps = [...el.querySelectorAll('.lf-opt')].map((row) =>
              Math.abs(row.getBoundingClientRect().bottom - end)
            );
            return el.scrollHeight > el.clientHeight && Math.min(...gaps) < 1;
          })
        )
        .toBe(true);
    }
  });
});

test.describe('Card action', () => {
  test('is an icon at rest; the label slides out on hover or focus', async ({
    page,
  }) => {
    await page.goto('/shop/all');
    const card = page
      .locator('#filterable-product-grid .product-card')
      .filter({ has: page.locator('button.quick-view-trigger') })
      .first();
    const button = card.locator('button.quick-view-trigger');
    const width = async () => Math.round((await box(button)).width);

    await page.mouse.move(0, 0);
    await expect.poll(width).toBe(34);

    await card.locator('a').first().hover();
    await expect.poll(width).toBeGreaterThan(90);
    await expect(button.locator('.action-label')).toBeVisible();

    await page.mouse.move(0, 0);
    await expect.poll(width).toBe(34);
    // Focus from the keyboard: nothing to hover with
    await card.locator('a').first().focus();
    await page.keyboard.press('Tab');
    await expect(button).toBeFocused();
    await expect.poll(width).toBeGreaterThan(90);
  });
});

test.describe('Quick view drawer', () => {
  async function openQuickView(page: Page) {
    await page.goto('/shop/all');
    await page.waitForFunction(
      () => typeof window.openQuickView === 'function'
    );
    await page.evaluate((id) => window.openQuickView!(id), TEE.id);
    await expect(page.locator('#quick-view-product')).toBeVisible();
    await expect(page.locator('#quick-view-footer')).toBeVisible();
    // It slides in; measuring two boxes mid-slide compares two places
    await expect
      .poll(async () => (await box(page.locator('#quick-view-panel'))).x)
      .toBe(0);
  }

  test('has a 4px frame, and 4px between header, content and footer', async ({
    page,
  }) => {
    await openQuickView(page);
    const panel = page.locator('#quick-view-panel');
    await expect(panel).toHaveCSS('border-top-width', '4px');
    await expect(panel).toHaveCSS('border-right-width', '4px');
    await expect(page.locator('#mini-cart-panel')).toHaveCSS(
      'border-left-width',
      '4px'
    );

    const [header, content, footer] = await Promise.all(
      [0, 1, 2].map((i) =>
        box(page.locator('#quick-view-panel > div > *').nth(i))
      )
    );
    expect(Math.round(content.y - (header.y + header.height))).toBe(4);
    expect(Math.round(footer.y - (content.y + content.height))).toBe(4);
  });

  test('gives the description room above it', async ({ page }) => {
    await openQuickView(page);
    await expect(page.locator('#quick-view-description')).toHaveCSS(
      'padding-top',
      '16px'
    );
  });

  test("has the product page's stepper, a size down", async ({ page }) => {
    await openQuickView(page);
    const minus = page.locator('#quick-view-decrease');
    const field = page.locator('#quick-view-quantity');
    await expect(minus).toBeVisible();

    const a = await box(minus);
    const b = await box(field);
    expect([Math.round(a.width), Math.round(a.height)]).toEqual([48, 48]);
    expect([Math.round(b.width), Math.round(b.height)]).toEqual([48, 48]);
    expect(Math.round(b.x - (a.x + a.width))).toBe(2);
    expect(await css(minus, 'border-top-left-radius')).not.toBe('0px');
    expect(await css(minus, 'background-color')).toBe(
      await token(page, '--surface-tertiary')
    );
    // The product page's cells are set off by lines of page colour; on the
    // footer's surface the stepper has to draw its own
    const group = field.locator('..');
    const line = await token(page, '--surface-primary');
    await expect(group).toHaveCSS('background-color', line);
    await expect(group).toHaveCSS('outline-color', line);
    await expect(group).toHaveCSS('outline-width', '2px');
    const add = await box(page.locator('#quick-view-add-to-cart'));
    expect(Math.round(add.height)).toBe(48);
  });

  test('uses a site button for full details', async ({ page }) => {
    await openQuickView(page);
    await expect(page.locator('#quick-view-full-details')).toHaveAttribute(
      'data-variant',
      'quiet'
    );
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`the quiet button's label and line share a tone in ${scheme}`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await openQuickView(page);
      const button = page.locator('#quick-view-full-details');
      const meta = await token(page, '--content-meta');
      await expect(button).toHaveCSS('color', meta);
      await expect(button).toHaveCSS(
        'border-top-color',
        await page.evaluate(() => {
          const probe = document.createElement('div');
          probe.style.background =
            'color-mix(in oklab, var(--content-meta) 45%, transparent)';
          document.body.append(probe);
          const colour = getComputedStyle(probe).backgroundColor;
          probe.remove();
          return colour;
        })
      );
    });
  }
});
