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
  test('a line ends each section, open or shut; headings have no fill', async ({
    page,
  }) => {
    await page.goto('/shop/all');
    const sections = page.locator('#filter-form > .lf-section');
    await expect(sections.first()).toBeVisible();

    const first = await box(sections.nth(0));
    const second = await box(sections.nth(1));
    expect(Math.round(second.y - (first.y + first.height))).toBe(4);

    const line = await token(page, '--border-primary');
    for (const section of await sections.all()) {
      await expect(section).toHaveCSS('border-bottom-width', '2px');
      await expect(section).toHaveCSS('border-bottom-color', line);
    }
    for (const head of await page.locator('#filter-form .lf-head').all()) {
      await expect(head).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
      await expect(head).toHaveCSS('border-bottom-width', '0px');
    }

    // An open group keeps 4px between its heading, its rows and the line
    const open = sections.nth(0);
    const head = await box(open.locator('.lf-head'));
    const rows = open.locator('.lf-list .lf-opt');
    const top = await box(rows.first());
    expect(Math.round(top.y - (head.y + head.height))).toBe(4);
    const end = await box(open.locator('.lf-list'));
    const outer = await box(open);
    expect(Math.round(outer.y + outer.height - (end.y + end.height))).toBe(6);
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
});

/** Makes the Brand group long enough to overrun the window. */
async function manyBrands(page: Page) {
  await page.goto('/shop/all');
  const list = page.locator('#filter-form .lf-brand .lf-list');
  await expect(list).toBeVisible();
  await list.evaluate((el) => {
    const row = el.querySelector('.lf-opt')!;
    for (let i = 0; i < 30; i++) el.append(row.cloneNode(true));
  });
  return list;
}

/** How much of a box's content is out of sight inside it. */
const hidden = (locator: Locator) =>
  locator.evaluate((el) => el.scrollHeight - el.clientHeight);

test.describe('A long filter column', () => {
  test.use({ viewport: { width: 1280, height: 640 } });

  /** Scrolls the page past the title, where the column sticks under the header. */
  async function scrollPastTitle(page: Page) {
    await page.evaluate(() => window.scrollTo(0, 600));
    await expect
      .poll(async () => (await box(page.locator('[data-rail]'))).y)
      .toBeLessThan(160);
  }

  test('a long group keeps a fixed height and cuts a row in half', async ({
    page,
  }) => {
    const list = await manyBrands(page);
    expect((await box(list)).height).toBe(240);
    expect(await hidden(list)).toBeGreaterThan(500);
    // Half a row at the bottom says there is more: not a sliver, not a whole row
    const showing = await list.evaluate((el) => {
      const end = el.getBoundingClientRect().bottom;
      return Array.from(el.querySelectorAll('.lf-opt'))
        .map((row) => row.getBoundingClientRect())
        .filter((r) => r.top < end && r.bottom > end)
        .map((r) => end - r.top);
    });
    expect(showing).toEqual([20]);
  });

  test('opening one group never resizes another', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await manyBrands(page);
    const brand = page.locator('#filter-form .lf-brand');
    const before = (await box(brand)).height;
    await page.locator('[data-section-toggle="sort"]').click();
    await expect(page.locator('#filter-section-sort')).not.toHaveClass(
      /is-closed/
    );
    await page
      .locator('#filter-form .lf-list')
      .first()
      .evaluate((el) => {
        const row = el.querySelector('.lf-opt')!;
        for (let i = 0; i < 10; i++) el.append(row.cloneNode(true));
      });
    await expect.poll(async () => (await box(brand)).height).toBe(before);
  });

  test('a laptop window holds both groups, Sort and the stock boxes', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 870 });
    await manyBrands(page);
    await scrollPastTitle(page);
    const last = await box(
      page.locator('#filter-form .lf-toggles .lf-opt').last()
    );
    expect(last.y + last.height).toBeLessThanOrEqual(870);
  });

  test('a short window scrolls the column to reach the stock boxes', async ({
    page,
  }) => {
    await manyBrands(page);
    await scrollPastTitle(page);
    const rail = page.locator('[data-rail]');
    await rail.evaluate((el) => (el.scrollTop = el.scrollHeight));
    const last = await box(
      page.locator('#filter-form .lf-toggles .lf-opt').last()
    );
    expect(last.y + last.height).toBeLessThanOrEqual(640);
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

test.describe('News', () => {
  test('filters look like the shop filters', async ({ page }) => {
    await page.goto('/news');
    const section = page.locator('#news-filter-form .lf-section').first();
    await expect(section).toHaveCSS('border-bottom-width', '2px');
    await expect(section.locator('.lf-head')).toHaveCSS(
      'background-color',
      'rgba(0, 0, 0, 0)'
    );
    const rows = page.locator('#news-filter-form .lf-opt');
    const first = await box(rows.nth(0));
    expect(first.height).toBeGreaterThanOrEqual(40);
    await expect(rows.first()).toHaveCSS(
      'background-color',
      await token(page, '--ui-card-surface')
    );
  });

  for (const width of [1280, 1600]) {
    test(`at ${width}px a card is as wide as the filter column, framed 4px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/news?view=grid');
      const card = page.locator('#filterable-article-grid a.news-card').first();
      await expect(card).toBeVisible();
      const column = await box(page.locator('#news-filter-container'));
      const outer = await box(card);
      expect(Math.abs(outer.width - column.width)).toBeLessThanOrEqual(1);

      const photo = await box(card.locator('.news-photo'));
      expect(Math.round(photo.x - outer.x)).toBe(4);
      expect(Math.round(photo.y - outer.y)).toBe(4);

      await page.mouse.move(0, 0);
      await expect(card).toHaveCSS(
        'background-color',
        await token(page, '--ui-card-surface')
      );
      await card.hover();
      await expect(card).toHaveCSS(
        'background-color',
        await token(page, '--surface-primary')
      );
    });
  }
});
