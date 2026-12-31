import { test, expect, type Page, type Locator } from '@playwright/test';
import { TEE } from './fixtures/square-catalog.mjs';

/**
 * The look of the listing filters, the card's quiet action and the Quick view
 * drawer, against the real pages and the Square stub's catalog.
 *
 * Pins the spacing rule (4px between separate blocks, 4px between the parts of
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
/** Cards grow into place: measure them once they have settled. */
const settled = (page: Page) =>
  page.waitForFunction(() =>
    document
      .getAnimations()
      .every(
        (a) =>
          (a as CSSAnimation).animationName !== 'card-entrance' ||
          a.playState === 'finished'
      )
  );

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
      await expect(section).toHaveCSS('border-bottom-width', '4px');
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
    expect(Math.round(outer.y + outer.height - (end.y + end.height))).toBe(8);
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
    // The last group, then the switches: the same 4px as between any two blocks
    // (Sort is over the grid here)
    const last = await box(
      page
        .locator('#filter-form > .lf-section:not([data-filter-part="sort"])')
        .last()
    );
    const toggles = await box(page.locator('#filter-form .lf-toggles'));
    expect(Math.round(toggles.y - (last.y + last.height))).toBe(4);

    const hover = await token(page, '--surface-primary');
    await rows.nth(1).hover();
    await expect(rows.nth(1)).toHaveCSS('background-color', hover);
    const toggle = page.locator('#filter-form .lf-toggles .lf-opt').first();
    await toggle.hover();
    // The switches rest bare on the page, so they take the card colour instead
    await expect(toggle).toHaveCSS(
      'background-color',
      await token(page, '--surface-secondary')
    );
  });
});

test.describe('Listing grid', () => {
  for (const width of [1100, 1280, 1600]) {
    test(`at ${width}px the filter column is as wide as a card`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/shop/all');
      await settled(page);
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
    await settled(page);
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
    await page.locator('[data-section-toggle="category"]').click();
    await expect(page.locator('#filter-section-category')).toHaveClass(
      /is-closed/
    );
    await page.locator('[data-section-toggle="category"]').click();
    await page
      .locator('#filter-form .lf-list')
      .first()
      .evaluate((el) => {
        const row = el.querySelector('.lf-opt')!;
        for (let i = 0; i < 10; i++) el.append(row.cloneNode(true));
      });
    await expect.poll(async () => (await box(brand)).height).toBe(before);
  });

  test('a laptop window holds both groups and the stock boxes', async ({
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
    await settled(page);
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
    // The typed field is wider than the buttons beside it
    expect([Math.round(b.width), Math.round(b.height)]).toEqual([64, 48]);
    expect(Math.round(b.x - (a.x + a.width))).toBe(4);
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
    await expect(group).toHaveCSS('outline-width', '4px');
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

test.describe('Sort menu', () => {
  const button = (page: Page) =>
    page.locator('[data-sort-menu="shop-sort"] .sort-menu-button');

  test('sits over the grid at chip height, not in the column', async ({
    page,
  }) => {
    await page.goto('/shop/all');
    await expect(
      page.locator('#filter-form [data-filter-part="sort"]')
    ).toBeHidden();
    const sort = await box(button(page));
    expect(Math.round(sort.height)).toBe(38);
    const grid = await box(page.locator('#filterable-product-grid'));
    expect(Math.round(sort.x + sort.width - (grid.x + grid.width))).toBe(0);
  });

  test('orders the listing, says which order, and closes', async ({ page }) => {
    await page.goto('/shop/all');
    await page.waitForLoadState('load');
    await button(page).click();
    await page.getByRole('button', { name: 'Price: high to low' }).click();
    await expect(page).toHaveURL(/sort=price-desc/);
    await expect(button(page)).toContainText('Price: high to low');
    await expect(button(page)).toHaveAttribute('aria-expanded', 'false');

    await button(page).click();
    await page.keyboard.press('Escape');
    await expect(button(page)).toHaveAttribute('aria-expanded', 'false');
    await expect(button(page)).toBeFocused();
  });

  for (const [path, id] of [
    ['/shop/all', 'shop-sort'],
    ['/news', 'news-sort'],
  ]) {
    test(`keeps "Sort" 4px apart from the order on ${path}`, async ({
      page,
    }) => {
      await page.goto(path);
      const menu = page.locator(`[data-sort-menu="${id}"]`);
      const label = await box(menu.locator('.sort-menu-label'));
      const value = await box(menu.locator('.sort-menu-value'));
      expect(Math.round(value.x - (label.x + label.width))).toBe(4);
      expect(Math.round(value.height)).toBe(38);
    });
  }

  test('is the same menu on a category page', async ({ page }) => {
    await page.goto('/category/tees');
    await expect(button(page)).toContainText('Brand: A to Z');
  });

  test('on a phone, Sort stays in the bottom bar', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/shop/all');
    await page.waitForLoadState('load');
    await expect(button(page)).toBeHidden();
    await page.locator('.lf-dock [data-open-sheet="sort"]').click();
    await expect(
      page.locator('#filter-form [data-filter-part="sort"]')
    ).toBeVisible();
  });
});

test.describe('News', () => {
  const card = (page: Page) =>
    page.locator('#filterable-article-grid a.news-card').first();
  const open = async (page: Page, path = '/news?view=grid') => {
    await page.goto(path);
    await page.waitForLoadState('load');
    await expect(card(page)).toBeVisible();
    await settled(page);
  };

  test('is laid out like a listing: count over filters, controls over cards', async ({
    page,
  }) => {
    await open(page);
    const count = await box(page.locator('.lf-count'));
    const column = await box(page.locator('[data-rail]'));
    const search = await box(page.locator('#news-search'));
    const sort = await box(
      page.locator('[data-sort-menu="news-sort"] .sort-menu-button')
    );
    const list = await box(page.locator('[data-view="list"]'));
    const first = await box(card(page));
    const title = await box(page.locator('h1'));

    expect(title.y + title.height).toBeLessThanOrEqual(search.y);
    expect(Math.abs(count.width - column.width)).toBeLessThanOrEqual(1);
    expect(Math.abs(first.width - column.width)).toBeLessThanOrEqual(1);
    for (const control of [search, sort, list]) {
      expect(Math.round(control.height)).toBe(38);
    }
    const form = await box(page.locator('.news-search'));
    expect(Math.round(form.x - first.x)).toBe(0);
  });

  test('a line ends each group; every group folds and rows are 40px', async ({
    page,
  }) => {
    await open(page);
    const sections = page.locator(
      '#news-filter-form .lf-section:not([data-filter-part="sort"])'
    );
    await expect(sections).toHaveCount(3);
    for (const section of await sections.all()) {
      await expect(section).toHaveCSS('border-bottom-width', '4px');
      await expect(section.locator('[data-section-toggle]')).toHaveAttribute(
        'aria-expanded',
        'true'
      );
    }
    const row = await box(page.locator('#news-filter-form .lf-opt').first());
    expect(row.height).toBeGreaterThanOrEqual(40);
  });

  test('Published is radios; a choice can be cleared from its heading', async ({
    page,
  }) => {
    await open(page);
    await expect(page.locator('input[name="dateRange"]')).toHaveCount(4);
    await expect(
      page.locator('input[name="dateRange"]').first()
    ).toHaveAttribute('type', 'radio');
    await open(page, '/news?view=grid&categories=shop-news');
    await page.getByRole('link', { name: 'Clear category filters' }).click();
    await expect(page).not.toHaveURL(/categories=/);
  });

  test('tags are searched, then picked onto a row below the bar', async ({
    page,
  }) => {
    await open(page);
    const tag = page.locator('.news-tag', { hasText: 'Block Party' });
    // A local store left on our own posts has none; CI starts on the stub blog
    test.skip((await tag.count()) === 0, 'no tagged post in the local store');
    await expect(tag).toBeHidden();
    await page.getByPlaceholder('Filter by tag').fill('block');
    await expect(tag).toBeVisible();
    await tag.click();
    await expect(page).toHaveURL(/tags=block-party/);

    const chip = page.locator('.news-chips .lf-chip', {
      hasText: 'Block Party',
    });
    await expect(chip).toBeVisible();
    const bar = await box(page.locator('.news-search'));
    expect((await box(chip)).y).toBeGreaterThan(bar.y + bar.height);
    await chip.click();
    await expect(page).not.toHaveURL(/tags=/);
  });

  test('Sort is the listing menu, and keeps the other choices', async ({
    page,
  }) => {
    await open(page, '/news?view=grid&categories=shop-news');
    const sort = page.locator('[data-sort-menu="news-sort"] .sort-menu-button');
    await sort.click();
    await page.getByRole('button', { name: 'Oldest first' }).click();
    await expect(page).toHaveURL(/sort=oldest/);
    await expect(page).toHaveURL(/categories=shop-news/);
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`labels, search and the chosen view use button colours in ${scheme} mode`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await open(page);
      const colour = await token(page, '--ui-button-surface');
      for (const part of [
        page.locator('.news-label').first(),
        page.locator('.news-search button'),
        page.locator('[data-view="grid"]'),
      ]) {
        await expect(part).toHaveCSS('background-color', colour);
      }
    });
  }

  for (const scheme of ['light', 'dark'] as const) {
    for (const view of ['grid', 'list']) {
      test(`a hovered ${view} card turns page color in ${scheme} mode`, async ({
        page,
      }) => {
        await page.emulateMedia({ colorScheme: scheme });
        await open(page, `/news?view=${view}`);
        const blocks = [
          card(page).locator('.news-text'),
          card(page).locator(view === 'grid' ? 'time' : '.news-day'),
        ];
        await page.mouse.move(0, 0);
        const rest = await token(page, '--ui-card-surface');
        for (const block of blocks) {
          await expect(block).toHaveCSS('background-color', rest);
        }
        await card(page).hover();
        const paper = await token(page, '--surface-primary');
        for (const block of blocks) {
          await expect(block).toHaveCSS('background-color', paper);
        }
      });
    }
  }

  test('a grid photo is square, like a product card', async ({ page }) => {
    await open(page);
    const photo = await box(card(page).locator('.news-photo'));
    expect(Math.abs(photo.width - photo.height)).toBeLessThanOrEqual(1);
  });

  // What the first card shows, and every size of that photo the page asked for
  const firstPhoto = async (page: Page) => {
    const asked: string[] = [];
    page.on('request', (request) => asked.push(request.url()));
    await open(page);
    const img = card(page).locator('img');
    // A first post with no photo has no source to pick from
    test.skip(
      (await card(page).locator('source').count()) === 0,
      'no photo on the first post'
    );
    await expect
      .poll(() => img.evaluate((el) => (el as HTMLImageElement).currentSrc))
      .toContain('/.netlify/images');
    const shown = new URL(
      await img.evaluate((el) => (el as HTMLImageElement).currentSrc)
    );
    const path = encodeURIComponent(shown.searchParams.get('url')!);
    return {
      width: Number(shown.searchParams.get('w')),
      quality: Number(shown.searchParams.get('q')),
      card: (await box(img)).width,
      sizesAsked: new Set(asked.filter((url) => url.includes(path))).size,
    };
  };

  test('a normal screen gets the small grid photo, once', async ({ page }) => {
    const photo = await firstPhoto(page);
    expect(photo).toMatchObject({ width: 320, quality: 85, sizesAsked: 1 });
  });

  test.describe('on a retina screen', () => {
    test.use({ deviceScaleFactor: 2 });

    test('a grid photo has a pixel for each screen pixel, asked for once', async ({
      page,
    }) => {
      const photo = await firstPhoto(page);
      expect(photo.width).toBeGreaterThanOrEqual(photo.card * 2);
      expect(photo.sizesAsked).toBe(1);
    });
  });

  test('a grid card leaves room under its words', async ({ page }) => {
    await open(page);
    await expect(card(page).locator('.news-text')).toHaveCSS(
      'padding-bottom',
      '24px'
    );
  });

  test('search is a field and a worded button, shaped like the email row', async ({
    page,
  }) => {
    await open(page);
    const input = page.locator('#news-search');
    const go = page.getByRole('button', { name: 'Search', exact: true });
    await expect(go).toHaveText('Search');
    for (const part of [input, go]) {
      await expect(part).toHaveCSS('border-radius', '4px');
    }
    await expect(input).toHaveCSS('border-top-width', '1px');
    const field = await box(input);
    const button = await box(go);
    expect(Math.round(button.x - (field.x + field.width))).toBe(4);
    expect(Math.round(button.height)).toBe(38);

    // The magnifier sits in the field, in the placeholder's colour
    const icon = page.locator('.news-search-field svg');
    const inside = await box(icon);
    expect(inside.x).toBeGreaterThan(field.x);
    expect(inside.x + inside.width).toBeLessThan(field.x + field.width);
    const meta = await token(page, '--content-meta');
    await expect(icon).toHaveCSS('color', meta);
  });

  test('a phone has an icon button, and no icon in the field', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page);
    const go = page.getByRole('button', { name: 'Search', exact: true });
    await expect(go.locator('svg')).toBeVisible();
    await expect(go.locator('span')).toBeHidden();
    await expect(page.locator('.news-search-field svg')).toBeHidden();
    const button = await box(go);
    expect(Math.round(button.width)).toBe(44);
    expect(Math.round(button.height)).toBe(44);
  });

  test('a phone leaves 4px between the bar and the cards', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page);
    await expect
      .poll(async () => {
        const bar = await box(page.locator('.news-bar'));
        const first = await box(card(page));
        return Math.round(first.y - (bar.y + bar.height));
      })
      .toBe(4);
  });

  test('many tag matches scroll, leaving Show in reach on a phone', async ({
    page,
  }) => {
    // A short phone, where there is least room
    await page.setViewportSize({ width: 375, height: 560 });
    await open(page);
    // A local store left on our own posts has none; CI starts on the stub blog
    test.skip(
      (await page.locator('.news-tag').count()) === 0,
      'no tagged post in the local store'
    );
    await page.locator('.lf-dock [data-open-sheet="filter"]').click();
    await page.evaluate(() => {
      const list = document.querySelector('.news-tags')!;
      const tag = list.querySelector('.news-tag')!;
      for (let i = 0; i < 80; i++) {
        const copy = tag.cloneNode(true) as HTMLElement;
        copy.classList.add('is-hit');
        list.append(copy);
      }
    });
    const show = page.locator('#news-filter-form [data-sheet-done]');
    await expect(show).toBeInViewport({ ratio: 1 });
    // Nothing is squeezed over its neighbour, and the last group is reachable
    const last = await box(page.locator('.news-tag').last());
    const published = page.locator('#news-filter-form .lf-head', {
      hasText: 'Published',
    });
    expect((await box(published)).y).toBeGreaterThanOrEqual(
      last.y + last.height
    );
    await page
      .locator('input[name="dateRange"]')
      .last()
      .scrollIntoViewIfNeeded();
    await expect(page.locator('input[name="dateRange"]').last()).toBeInViewport(
      { ratio: 1 }
    );
    await expect(show).toBeInViewport({ ratio: 1 });
  });

  test('the search placeholder is whole on a phone', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await open(page);
    const spare = await page.locator('#news-search').evaluate((el) => {
      const input = el as HTMLInputElement;
      const style = getComputedStyle(input);
      const pen = document.createElement('canvas').getContext('2d')!;
      pen.font = `${style.fontSize} ${style.fontFamily}`;
      return (
        input.clientWidth -
        parseFloat(style.paddingLeft) -
        parseFloat(style.paddingRight) -
        pen.measureText(input.placeholder).width
      );
    });
    expect(spare).toBeGreaterThanOrEqual(0);
  });

  test('search, Sort and the view switch stand 12px apart', async ({
    page,
  }) => {
    await open(page);
    const search = await box(page.locator('.news-search'));
    const sort = await box(page.locator('[data-sort-menu="news-sort"]'));
    const views = await box(page.locator('.news-views'));
    expect(Math.round(sort.x - (search.x + search.width))).toBe(12);
    expect(Math.round(views.x - (sort.x + sort.width))).toBe(12);
  });

  for (const path of ['/news?view=grid', '/shop/all']) {
    test(`the stuck bar meets the header on ${path}`, async ({ page }) => {
      // Short enough that a local store with few posts can still scroll
      await page.setViewportSize({ width: 1280, height: 500 });
      await page.goto(path);
      await page.waitForLoadState('load');
      await page.evaluate(() => window.scrollTo(0, 600));
      await expect
        .poll(() =>
          page.evaluate(() => {
            const header = document.querySelector('header')!;
            const bar = document.querySelector('.lf-toolbar')!;
            return (
              bar.getBoundingClientRect().top -
              header.getBoundingClientRect().bottom
            );
          })
        )
        .toBeCloseTo(0, 0);
    });
  }

  test('the tag field is marked with a hash, not a second magnifier', async ({
    page,
  }) => {
    await open(page);
    const field = page.locator('.news-tagfield');
    await expect(field).toContainText('#');
    await expect(field.locator('svg')).toHaveCount(0);
    await expect(page.locator('[data-tag-search]')).toHaveAttribute(
      'placeholder',
      'Filter by tag'
    );
  });

  test('a focused search field draws one ring', async ({ page }) => {
    await open(page);
    for (const field of ['#news-search', '[data-tag-search]']) {
      const input = page.locator(field);
      await input.focus();
      await expect(input).toHaveCSS('box-shadow', 'none');
    }
  });

  test('a grid card is blocks: photo, label and date, then words', async ({
    page,
  }) => {
    await open(page);
    const outer = await box(card(page));
    const photo = await box(card(page).locator('.news-photo'));
    expect(Math.round(photo.x - outer.x)).toBe(0);
    const label = await box(card(page).locator('.news-label'));
    const date = card(page).locator('time');
    await expect(date).toHaveText(/^\d\d\.\d\d\.\d\d$/);
    expect(Math.round(label.y - (photo.y + photo.height))).toBe(4);
    expect((await box(date)).x).toBeGreaterThan(label.x + label.width);
    await expect(card(page).locator('.news-excerpt')).toHaveCSS(
      '-webkit-line-clamp',
      '2'
    );
  });

  test('a list row puts the label under the date', async ({ page }) => {
    await open(page, '/news?view=list');
    const date = card(page).locator('time');
    await expect(date).toContainText(/[A-Z][a-z]{2} 20\d\d/);
    const label = await box(card(page).locator('.news-label'));
    expect(label.y).toBeGreaterThan((await box(date)).y);
    await expect(card(page).locator('.news-excerpt')).toHaveCSS(
      '-webkit-line-clamp',
      '2'
    );
  });

  for (const [width, columns] of [
    [1366, 1],
    [1512, 2],
  ]) {
    test(`at ${width}px the list is ${columns} across`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await open(page, '/news?view=list');
      const tracks = await css(
        page.locator('#filterable-article-grid'),
        'grid-template-columns'
      );
      expect(tracks.split(' ')).toHaveLength(columns);
    });
  }

  test('on a phone, two bottom buttons open sheets', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page);
    await expect(page.locator('.lf-dock button')).toHaveText([
      /Filter/,
      /Sort/,
    ]);
    await page.locator('.lf-dock [data-open-sheet="filter"]').click();
    for (const group of ['Categories', 'Published']) {
      await expect(
        page.locator('#news-filter-form .lf-head', { hasText: group })
      ).toBeVisible();
    }
    await page.getByRole('checkbox', { name: /Shop News/ }).check();
    await expect(page).not.toHaveURL(/categories=/);
    await page.locator('#news-filter-form [data-sheet-done]').click();
    await expect(page).toHaveURL(/categories=shop-news/);
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth
      )
    ).toBe(0);
  });
});
