import { test, expect, type Page } from '@playwright/test';
import {
  TEE,
  DECK,
  PROMO,
  SOURCE,
  ACME_DECK_TWO,
} from './fixtures/square-catalog.mjs';

/**
 * PDP accessibility and robustness, against the real page and the Square
 * stub's catalog (see playwright.stub.config.ts).
 *
 * - Quantity stepper buttons have names (they were a bare "-" and "+")
 * - The hero uses a plain, variant-aware alt (it had role="img" plus an
 *   aria-label that overrode alt)
 * - The hero is visible without JavaScript (it started at opacity-0 and
 *   relied on a script to reveal it)
 */

const pdp = (product: { id: string }, query = '') =>
  `/product/${product.id}${query}`;

async function open(page: Page, url: string) {
  await page.goto(url);
  await expect(page.locator('#add-to-cart-button')).toHaveAttribute(
    'data-add-to-cart-ready',
    'true'
  );
}

test.describe('PDP quantity stepper', () => {
  test('the − and + buttons have accessible names', async ({ page }) => {
    await open(page, pdp(TEE)); // Black/S has 5 in stock, so the stepper shows

    const decrease = page.getByRole('button', { name: 'Decrease quantity' });
    const increase = page.getByRole('button', { name: 'Increase quantity' });
    await expect(decrease).toBeVisible();
    await expect(increase).toBeVisible();

    // The glyphs are decoration; the names come from aria-label
    await expect(increase).toHaveAttribute('aria-label', 'Increase quantity');
  });

  test('the buttons still work', async ({ page }) => {
    await open(page, pdp(TEE));
    const input = page.locator('#quantity-input');

    await page.getByRole('button', { name: 'Increase quantity' }).click();
    await expect(input).toHaveValue('2');
    await page.getByRole('button', { name: 'Decrease quantity' }).click();
    await expect(input).toHaveValue('1');
  });
});

test.describe('PDP hero image alt text', () => {
  test('is a plain image with a color-aware alt, not role="img" + aria-label', async ({
    page,
  }) => {
    await open(page, pdp(TEE));
    const hero = page.locator('#product-image');

    await expect(hero).not.toHaveAttribute('role', /.*/);
    await expect(hero).not.toHaveAttribute('aria-label', /.*/);
    await expect(hero).toHaveAttribute('alt', 'Test Tee — Black');
  });

  test('follows the selected color', async ({ page }) => {
    await open(page, pdp(TEE));
    const hero = page.locator('#product-image');

    await page
      .locator(
        '.attribute-button[data-attribute-type="color"][data-attribute-value="White"]'
      )
      .click();
    await expect(hero).toHaveAttribute('alt', 'Test Tee — White');
  });

  test('is rendered by the server for the requested variant', async ({
    page,
  }) => {
    const html = await (
      await page.request.get(pdp(TEE, '?variant=white-s'))
    ).text();
    const hero = html.match(/<img[^>]*id="product-image"[^>]*>/)?.[0] ?? '';

    expect(hero).toContain('alt="Test Tee — White"');
  });

  test('leaves size out of the alt text when there is no color', async ({
    page,
  }) => {
    await open(page, pdp(DECK));
    await expect(page.locator('#product-image')).toHaveAttribute(
      'alt',
      'Test Deck'
    );
  });
});

test.describe('PDP hero without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('is visible, and the loading skeleton does not sit over it', async ({
    page,
  }) => {
    await page.goto(pdp(TEE));

    // The hero starts at opacity-0 and a script reveals it; with no script it
    // must not stay invisible. The skeleton is absolutely positioned (it paints
    // above the image), and nothing removes it without JS.
    await expect(page.locator('#product-image')).toHaveCSS('opacity', '1');
    await expect(page.locator('#pdp-image-placeholder')).toBeHidden();
  });
});

test.describe('PDP back link on small screens', () => {
  test.describe('phone viewport', () => {
    test.use({ viewport: { width: 375, height: 800 } });

    test('links back to the product category, above the image', async ({
      page,
    }) => {
      await page.goto(pdp(TEE));

      const back = page.getByRole('link', { name: 'Back to Test Goods' });
      await expect(back).toBeVisible();
      await expect(back).toHaveAttribute('href', '/category/test-goods');

      // Tall enough to tap, and above the hero rather than buried below it
      const link = await back.boundingBox();
      const hero = await page.locator('#product-image-container').boundingBox();
      expect(link!.height).toBeGreaterThanOrEqual(44);
      expect(link!.y).toBeLessThan(hero!.y);
    });

    test('falls back to the shop for a product with no category', async ({
      page,
    }) => {
      await page.goto(pdp(DECK));

      const back = page.getByRole('link', { name: 'Back to Shop' });
      await expect(back).toBeVisible();
      await expect(back).toHaveAttribute('href', '/shop/all');
    });

    test('adds no second BreadcrumbList to the structured data', async ({
      page,
    }) => {
      await page.goto(pdp(TEE));

      const lists = await page
        .locator('script[type="application/ld+json"]')
        .evaluateAll(
          (els) =>
            els.filter((e) =>
              (e.textContent ?? '').includes('"BreadcrumbList"')
            ).length
        );
      expect(lists).toBe(1);
    });
  });

  test.describe('desktop viewport', () => {
    test.use({ viewport: { width: 1280, height: 900 } });

    test('keeps the breadcrumb trail and hides the back link', async ({
      page,
    }) => {
      await page.goto(pdp(TEE));

      await expect(
        page.getByRole('navigation', { name: 'Breadcrumb' })
      ).toBeVisible();
      await expect(page.getByRole('link', { name: /^Back to / })).toBeHidden();
    });
  });
});

test.describe('PDP panel blocks', () => {
  test('breadcrumbs sit in their own block above the name', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await open(page, pdp(TEE));
    const first = page.locator('.product-info > *').first();

    await expect(first.locator('.breadcrumb-nav')).toBeVisible();
    await expect(first.locator('h1')).toHaveCount(0);
  });

  test('a regular price sits to the right of the sale price', async ({
    page,
  }) => {
    await open(page, pdp(TEE));
    // No stub product is on sale: show the element the sale path fills
    await page.locator('#original-price-display').evaluate((el) => {
      el.textContent = '$99.00';
      el.classList.remove('hidden');
    });

    const price = (await page.locator('#price-display').boundingBox())!;
    const was = (await page.locator('#original-price-display').boundingBox())!;

    expect(was.x).toBeGreaterThanOrEqual(price.x + price.width);
    expect(was.y).toBeLessThan(price.y + price.height);
    expect(was.y + was.height).toBeGreaterThan(price.y);
  });
});

test.describe('PDP "Before you buy"', () => {
  test('each row opens in place, with no popup, and today is marked', async ({
    page,
  }) => {
    await open(page, pdp(TEE));
    const rows = page.locator('.product-info details');
    await expect(rows.locator('summary')).toHaveText([
      // Not "Easy returns": the policy says all sales are final
      'All sales final',
      'Local pickup available',
      'Secure checkout',
    ]);

    for (const row of await rows.all()) {
      await row.locator('summary').click();
      await expect(row).toHaveAttribute('open', '');
    }
    await expect(page.locator('#modal-backdrop')).toBeHidden();
    await expect(rows.nth(0)).toContainText('Return Policy');

    // The day at the shop, whichever line of the week holds it
    const today = await page.evaluate(() =>
      new Intl.DateTimeFormat('en-US', {
        weekday: 'long',
        timeZone: 'America/Chicago',
      }).format(new Date())
    );
    await expect(page.locator('[aria-current="date"]')).toHaveAttribute(
      'data-days',
      new RegExp(today)
    );
  });

  // The panel is taller than this window, and held by its bottom edge
  test('opening a row while the photos are scrolled keeps it where it was', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 600 });
    await open(page, pdp(DECK));
    await page.evaluate(() =>
      window.scrollTo({ top: 400, behavior: 'instant' })
    );
    const summary = page
      .locator('.product-info summary')
      .filter({ hasText: 'Secure checkout' });
    await expect(summary).toBeInViewport();
    const before = (await summary.boundingBox())!.y;

    await summary.click();
    // ResizeObserver reports after layout; give it two frames
    await page.evaluate(
      () =>
        new Promise((done) =>
          requestAnimationFrame(() => requestAnimationFrame(done))
        )
    );
    expect(Math.abs((await summary.boundingBox())!.y - before)).toBeLessThan(2);

    // and scrolling on brings the rest of the row into view
    await page.evaluate(() =>
      window.scrollBy({ top: 500, behavior: 'instant' })
    );
    await expect(
      page.getByText('Need help?', { exact: false })
    ).toBeInViewport();
  });
});

test.describe('PDP size guide', () => {
  test('is a "Before you buy" row, with no second link by the sizes', async ({
    page,
  }) => {
    await open(page, pdp(PROMO));
    const row = page
      .locator('.product-info details')
      .filter({ hasText: 'Size guide' });
    await expect(row.locator('table')).toBeHidden();
    await expect(page.getByRole('button', { name: 'Size Guide' })).toHaveCount(
      0
    );

    await row.locator('summary').click();

    await expect(row.locator('table')).toBeVisible();
  });
});

// A fixed bottom bar was tried and rejected for covering the variants (see
// plans/archive/204), so the phone layout has to earn its place without one.
test.describe('PDP on a phone', () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test('has the size choices on the first screen and Add to Cart no lower than before', async ({
    page,
  }) => {
    await open(page, pdp(TEE)); // two options and a quantity stepper

    const firstChip = await page
      .locator('.attribute-button')
      .first()
      .boundingBox();
    const add = await page.locator('#add-to-cart-button').boundingBox();
    expect(firstChip!.y + firstChip!.height).toBeLessThanOrEqual(812);
    // 846 is where it started before the one-panel layout, on this product
    expect(Math.floor(add!.y)).toBeLessThanOrEqual(846);
  });
});

test.describe('PDP photo on a wide, short window', () => {
  test.use({ viewport: { width: 1440, height: 800 } });

  // The column's share of the width made the square taller than the window
  test('is still square, and fits under the header whole', async ({ page }) => {
    await open(page, pdp(DECK));
    const header = (await page.locator('#site-header').boundingBox())!.height;

    await expect
      .poll(async () => {
        const box = (await page
          .locator('#product-image-container')
          .boundingBox())!;
        return [
          Math.abs(box.width - box.height) < 1,
          box.height <= 800 - header + 0.5,
        ];
      })
      .toEqual([true, true]);
  });
});

test.describe('PDP buying block', () => {
  test('heads the quantity like the other choices, count beside it', async ({
    page,
  }) => {
    await open(page, pdp(TEE));
    const section = page.locator('#quantity-section');
    const count = page.locator('#remaining-count');
    await expect(section.getByText('Qty', { exact: true })).toBeVisible();
    await expect(count).toHaveText('5 available');

    const text = (await count.boundingBox())!;
    const stepper = (await page.locator('#quantity-stepper').boundingBox())!;
    expect(text.x).toBeGreaterThanOrEqual(stepper.x + stepper.width);

    // With one left there is no stepper: the row is about stock instead
    await page
      .locator('#quantity-stepper')
      .evaluate((el) => el.classList.add('hidden'));
    await expect(section.getByText('Qty', { exact: true })).toBeHidden();
    await expect(section.getByText('Stock', { exact: true })).toBeVisible();
    await expect(count).toBeVisible();
  });
});

test.describe('PDP breadcrumbs', () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test('leave the name to the heading, and keep it for readers and search', async ({
    page,
  }) => {
    await open(page, pdp(TEE));
    const trail = page.getByRole('navigation', { name: 'Breadcrumb' });
    const current = trail.locator('[aria-current="page"]');

    await expect(current).toHaveText('Test Tee');
    // Its list item is clipped to a pixel, as screen-reader-only text is
    expect(
      (await current.locator('..').boundingBox())!.width
    ).toBeLessThanOrEqual(1);
    // One slash between each pair of links, none left trailing
    const links = await trail.getByRole('link').count();
    await expect(trail.getByText('/', { exact: true })).toHaveCount(links - 1);
    const data = await page
      .locator('script[type="application/ld+json"]')
      .allTextContents();
    expect(data.find((d) => d.includes('"BreadcrumbList"'))).toContain(
      'Test Tee'
    );
  });
});

test.describe('PDP info beside the photos', () => {
  test.use({ viewport: { width: 1440, height: 600 } });

  test('stays in view while the photos scroll, with no scrollbar of its own', async ({
    page,
  }) => {
    await open(page, pdp(DECK)); // three photos, so the page is long

    // Instant: the site scrolls smoothly, and the check must not run mid-way
    await page.evaluate(() =>
      window.scrollTo({ top: 1200, behavior: 'instant' })
    );
    expect(await page.evaluate(() => window.scrollY)).toBe(1200);

    await expect(page.locator('#add-to-cart-button')).toBeInViewport();
    await expect(page.locator('.product-info')).toHaveCSS(
      'overflow-y',
      'visible'
    );
  });

  // One photo and a long panel used to leave most of the left column blank
  test('a single photo stays in view while the panel scrolls past it', async ({
    page,
  }) => {
    await open(page, pdp(TEE)); // one photo per color
    const photo = page.locator('#product-image-container');
    for (const summary of await page.locator('.product-info summary').all()) {
      await summary.click();
    }
    const panel = (await page.locator('.product-info').boundingBox())!;
    expect(panel.height).toBeGreaterThan(
      (await photo.boundingBox())!.height + 300
    );

    // To where the row ends at the bottom of the window (the panel's last 2px
    // is its line, drawn over the gap under the row)
    await page.locator('.pdp-columns').evaluate((el) =>
      window.scrollTo({
        top: el.getBoundingClientRect().bottom + scrollY - innerHeight,
        behavior: 'instant',
      })
    );

    await expect
      .poll(async () => {
        const box = (await photo.boundingBox())!;
        return Math.round(box.y + box.height);
      })
      .toBe(600);
  });
});

test.describe('PDP top line', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('badge and zoom borders sit on the line under the breadcrumbs', async ({
    page,
  }) => {
    await page.goto(pdp(ACME_DECK_TWO));
    const zoom = page.locator('#photo-stack [data-zoom]').first();
    await expect(zoom).toBeVisible();

    const bottom = async (selector: ReturnType<typeof page.locator>) => {
      const box = (await selector.boundingBox())!;
      return Math.round(box.y + box.height);
    };
    const line = await bottom(page.locator('.product-info > *').first());
    // Their borders are drawn inside them, over the 2px gap under the block
    expect(await bottom(zoom)).toBe(line + 2);
    expect(await bottom(page.locator('[data-overlay="stock"]'))).toBe(line + 2);
  });
});

// The home page sets the spacing: 4px between separate blocks, 2px between the
// parts of one block
for (const viewport of [
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
]) {
  test.describe(`PDP spacing at ${viewport.width}px`, () => {
    test.use({ viewport });

    test('4px between blocks, 2px inside them', async ({ page }) => {
      await open(page, pdp(TEE)); // so SOURCE has a recently viewed row
      await open(page, pdp(SOURCE));
      await expect(
        page.locator('#recently-viewed-container > *').first()
      ).toBeVisible();

      const gaps = await page.evaluate(() => {
        const box = (selector: string, i = 0) =>
          document.querySelectorAll(selector)[i].getBoundingClientRect();
        const below = (a: DOMRect, b: DOMRect) => Math.round(b.top - a.bottom);
        const beside = (a: DOMRect, b: DOMRect) => Math.round(b.left - a.right);
        const columns = box('.pdp-columns');
        const photo = box('#photo-stack');
        const info = box('.pdp-columns > :nth-child(2)');
        const brand = box('.related-products', 0);
        const rest = box('.related-products', 1);
        const recent = box('#recently-viewed-section');
        const [first, second] = [
          ...document.querySelectorAll('.product-info > *'),
        ]
          .map((el) => el.getBoundingClientRect())
          .filter((rect) => rect.height > 0);
        return {
          edge: Math.round(columns.left),
          photoToPanel:
            innerWidth >= 768 ? beside(photo, info) : below(photo, info),
          productToRow: below(columns, brand),
          rowToRow: below(brand, rest),
          rowToRecent: below(rest, recent),
          brandCards: beside(
            box('#brand-products-viewport .product-card', 0),
            box('#brand-products-viewport .product-card', 1)
          ),
          insidePanel: below(first, second),
        };
      });

      expect(gaps).toEqual({
        edge: 4,
        photoToPanel: 4,
        productToRow: 4,
        rowToRow: 4,
        rowToRecent: 4,
        brandCards: 4,
        insidePanel: 2,
      });
    });
  });
}

test.describe('PDP photo on a large screen', () => {
  test.use({ viewport: { width: 1920, height: 1080 } });

  // Past this the photo crowds the page and shop photos are upscaled
  test('stops at 720px', async ({ page }) => {
    await open(page, pdp(DECK));
    await expect
      .poll(async () =>
        Math.round(
          (await page.locator('#product-image-container').boundingBox())!.width
        )
      )
      .toBe(720);
  });
});
