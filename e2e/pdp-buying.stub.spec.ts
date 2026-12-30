import { test, expect, type Page } from '@playwright/test';
import { TEE, SOURCE, ACME_CAP } from './fixtures/square-catalog.mjs';

/**
 * The buying area of the product page: a panel capped at 600px so buttons do not
 * run long on wide screens, with a solid band beside it from the top of the page
 * to the row below. Only things that can be pressed are rounded boxes.
 */

async function open(page: Page, product: { id: string }) {
  await page.goto(`/product/${product.id}`);
  await expect(page.locator('#add-to-cart-button')).toHaveAttribute(
    'data-add-to-cart-ready',
    'true'
  );
}

const box = async (page: Page, selector: string) =>
  (await page.locator(selector).first().boundingBox())!;

// The painted colour of one pixel
async function pixel(page: Page, x: number, y: number) {
  const png = await page.screenshot({ clip: { x, y, width: 1, height: 1 } });
  return page.evaluate(async (data) => {
    const img = new Image();
    img.src = `data:image/png;base64,${data}`;
    await img.decode();
    const ctx = document.createElement('canvas').getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    return [...ctx.getImageData(0, 0, 1, 1).data.slice(0, 3)];
  }, png.toString('base64'));
}

// Gradients dither by a shade; the page's two surfaces differ by far more
const sameColour = (a: number[], b: number[]) =>
  a.every((channel, i) => Math.abs(channel - b[i]) <= 3);

test.describe('on a wide screen', () => {
  test.use({ viewport: { width: 1920, height: 1080 } });

  test('caps the panel, rows below the buying included', async ({ page }) => {
    await open(page, TEE);
    const panel = await box(page, '.product-info');
    const heading = await box(page, '.product-info h2.pdp-block');

    expect(panel.width).toBeCloseTo(600, 0);
    expect(heading.width).toBeCloseTo(panel.width, 0);
  });

  test('runs a solid band beside the panel, down to the row below', async ({
    page,
  }) => {
    await open(page, SOURCE);
    const panel = await box(page, '.product-info');
    const next = await box(page, '.related-products');
    const edge = panel.x + panel.width;
    // Scrolled so the last lines of the two columns are on screen
    await page.evaluate(
      (y) => window.scrollTo({ top: y - 600, behavior: 'instant' }),
      next.y
    );
    const bottom = (await box(page, '.related-products')).y - 6;
    const block = await pixel(page, panel.x + 4, bottom - 200);

    expect(sameColour(await pixel(page, edge + 40, bottom), block)).toBe(true);
    expect(sameColour(await pixel(page, edge + 1, bottom), block)).toBe(false);
  });

  test('leaves one line above the row below, not two', async ({ page }) => {
    await open(page, SOURCE);
    const last = await box(page, '.pdp-before > :last-child');
    const next = await box(page, '.related-products');

    expect(next.y - (last.y + last.height)).toBeCloseTo(4, 0);
  });

  test('ends a short panel level with the photo, no sliver under it', async ({
    page,
  }) => {
    await open(page, TEE);
    // Without its description the panel is shorter than the square photo
    await page
      .locator('.product-info > .pdp-block:not(:has(h1, nav))')
      .evaluateAll((blocks) => blocks.forEach((block) => block.remove()));
    await page
      .locator('.pdp-before > :not(h2, :last-child)')
      .evaluateAll((rows) => rows.forEach((row) => row.remove()));
    const last = await box(page, '.pdp-before > :last-child');
    const photo = await box(page, '#product-image-container');

    expect(last.y + last.height).toBeCloseTo(photo.y + photo.height, 0);
  });

  test('flags a sale in the stock row', async ({ page }) => {
    await open(page, TEE);
    const flag = page.locator('#sale-flag');
    await expect(flag).toBeHidden();

    // No stub product is on sale: show the cell the sale path reveals
    await flag.evaluate((el) => el.classList.remove('hidden'));
    await expect(flag).toHaveText('On Sale');
    const row = await box(page, '#quantity-section');
    const cell = (await flag.boundingBox())!;
    const count = await box(page, '#availability-indicator');
    expect(cell.height).toBeCloseTo(row.height, 0);
    expect(cell.x).toBeGreaterThan(count.x);

    // With one left there is no stepper: the flag leads, as "Out of Stock" does
    await page
      .locator('#quantity-stepper')
      .evaluate((el) => el.classList.add('hidden'));
    expect((await flag.boundingBox())!.x).toBeLessThan(
      (await box(page, '#availability-indicator')).x
    );
  });

  test('lays the options out as a grid under the price', async ({ page }) => {
    await open(page, TEE);
    const head = await box(
      page,
      '.product-info > .pdp-block:has(#price-display)'
    );
    const rows = page.locator('.pdp-rows .pdp-row:visible');
    const size = (await rows.nth(0).boundingBox())!;
    const color = (await rows.nth(1).boundingBox())!;
    const label = page.locator('.pdp-row-label:visible').first();
    const surface = await page
      .locator('.product-info > .pdp-block:has(#price-display)')
      .evaluate((el) => getComputedStyle(el).backgroundColor);

    expect(size.y).toBeCloseTo(head.y + head.height + 4, 0);
    expect(color.y).toBeCloseTo(size.y + size.height + 4, 0);
    await expect(label).toHaveCSS('background-color', surface);
    // 96px plus the panel's padding, at its widest
    expect((await label.boundingBox())!.width).toBeCloseTo(144, 0);
  });

  test('runs the cells and the button to the edges of the column', async ({
    page,
  }) => {
    await open(page, TEE);
    const column = await box(page, '.product-info');
    const button = await box(page, '#add-to-cart-button');
    const sizes = page.locator('[data-attribute-type="size"]');
    const first = (await sizes.first().boundingBox())!;
    const last = (await sizes.last().boundingBox())!;

    expect(button.x).toBeCloseTo(column.x, 0);
    expect(button.width).toBeCloseTo(column.width, 0);
    expect(last.x + last.width).toBeCloseTo(column.x + column.width, 0);
    expect(first.width).toBeCloseTo(last.width, 0);
  });

  test('rounds only what can be pressed', async ({ page }) => {
    await open(page, ACME_CAP);
    const single = page.locator('[aria-label="Option: Regular"]');

    await expect(single).toHaveCSS('border-top-left-radius', '0px');
    await expect(single).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(page.locator('#add-to-cart-button')).toHaveCSS(
      'border-top-left-radius',
      '4px'
    );
  });

  test('swaps the button for an email row when sold out', async ({ page }) => {
    await page.goto(`/product/${TEE.id}?variant=black-m`);
    const signUp = page.locator('#back-in-stock-section');
    await expect(signUp).toBeVisible();
    await expect(
      signUp.getByText('Out of Stock', { exact: true })
    ).toBeVisible();
    await expect(signUp.getByText('Stock', { exact: true })).toBeVisible();
    await expect(page.locator('#add-to-cart-button')).toBeHidden();

    // The flag is a cell of the grid: as tall as its row, and square
    const flag = signUp.getByText('Out of Stock', { exact: true });
    const cell = (await flag.boundingBox())!;
    const row = (await signUp.locator('.pdp-row').first().boundingBox())!;
    expect(cell.height).toBeCloseTo(row.height, 0);
    await expect(flag).toHaveCSS('border-top-left-radius', '0px');
    await expect(signUp).toContainText("Get notified if it's back");

    // No empty box left between the price and the first row
    const head = await box(
      page,
      '.product-info > .pdp-block:has(#price-display)'
    );
    const first = await box(page, '.pdp-rows .pdp-row:visible');
    expect(first.y).toBeCloseTo(head.y + head.height + 4, 0);

    const column = await box(page, '.product-info');
    const submit = await box(page, '#bis-submit');
    expect(submit.x + submit.width).toBeCloseTo(column.x + column.width, 0);
    // Nothing to report yet, so no empty bar under the form
    await expect(page.locator('#bis-status')).toBeHidden();
  });
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('uses the width, less the 4px edges, and has no band', async ({
    page,
  }) => {
    await open(page, TEE);
    await expect(page.locator('.pdp-columns')).toHaveCSS(
      'background-image',
      'none'
    );
    expect((await box(page, '.product-info')).width).toBeCloseTo(382, 0);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth
      )
    ).toBeLessThanOrEqual(0);
  });
});
