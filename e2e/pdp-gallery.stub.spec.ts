import { test, expect, type Page } from '@playwright/test';
import { TEE, DECK } from './fixtures/square-catalog.mjs';

/**
 * PDP photos: every image of the selected variation stacked (a swipe row on
 * phones), and the zoom lightbox, against the real page and the Square stub's
 * catalog (see playwright.stub.config.ts).
 *
 * DECK has three images shared by every size. TEE has one image per color.
 *
 * Images don't load under the stub (the image CDN isn't served), so
 * assertions read `src` and boxes, not pixels.
 */

const pdp = (product: { id: string }) => `/product/${product.id}`;

const zoom = (page: Page, nth = 0) =>
  page.locator('#photo-stack [data-zoom]').nth(nth);
const lightbox = (page: Page) => page.locator('#pdp-lightbox');
const photos = (page: Page) => page.locator('#photo-stack img');

async function open(page: Page, product: { id: string }) {
  await page.goto(pdp(product));
  await expect(page.locator('#add-to-cart-button')).toHaveAttribute(
    'data-add-to-cart-ready',
    'true'
  );
  // Zoom buttons stay hidden until the photo module has initialised
  await expect(zoom(page)).toBeVisible();
}

const sources = (page: Page) =>
  photos(page).evaluateAll((els) =>
    els.map((e) => decodeURIComponent(e.getAttribute('src') ?? ''))
  );

const boxes = (page: Page) =>
  page.locator('#photo-stack > *').evaluateAll((els) =>
    els.map((e) => {
      const { x, y, width, height } = e.getBoundingClientRect();
      return { x, y, width, height };
    })
  );

const lightboxSrc = (page: Page) =>
  page
    .locator('#pdp-lightbox-image')
    .evaluate((img) => decodeURIComponent((img as HTMLImageElement).src));

test.describe('PDP stacked photos', () => {
  test('show every image of the variant, one above the other', async ({
    page,
  }) => {
    await open(page, DECK);

    const srcs = await sources(page);
    expect(srcs).toHaveLength(3);
    expect(srcs[1]).toContain('IMG_DECK_2');
    expect(srcs[2]).toContain('IMG_DECK_3');

    const [first, second, third] = await boxes(page);
    expect(second.x).toBe(first.x);
    expect(second.y).toBeGreaterThanOrEqual(first.y + first.height);
    expect(third.y).toBeGreaterThanOrEqual(second.y + second.height);
  });

  test('show one photo when the variant has one', async ({ page }) => {
    await open(page, TEE);

    await expect(photos(page)).toHaveCount(1);
  });

  test.describe('on a phone', () => {
    test.use({ viewport: { width: 375, height: 800 }, hasTouch: true });

    test('are a sideways row that shows the next one peeking', async ({
      page,
    }) => {
      await open(page, DECK);

      const [first, second] = await boxes(page);
      expect(second.y).toBe(first.y);
      expect(first.width).toBeLessThan(375 * 0.9);
      expect(second.x).toBeLessThan(375);

      const stack = page.locator('#photo-stack');
      expect(
        await stack.evaluate((el) => el.scrollWidth - el.clientWidth)
      ).toBeGreaterThan(0);
      // The row scrolls; the page does not
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth
        )
      ).toBeLessThanOrEqual(0);
    });

    test('a single photo fills the row', async ({ page }) => {
      await open(page, TEE);

      const [only] = await boxes(page);
      const row = await page.locator('#photo-stack').boundingBox();
      expect(only.width).toBe(row!.width);
    });
  });
});

test.describe('PDP zoom lightbox', () => {
  test('its button fills the top right corner of every photo', async ({
    page,
  }) => {
    await open(page, DECK);

    for (const nth of [0, 1]) {
      const button = (await zoom(page, nth).boundingBox())!;
      const photo = (await zoom(page, nth).locator('..').boundingBox())!;
      expect(button.y).toBeCloseTo(photo.y, 0);
      expect(button.x + button.width).toBeCloseTo(photo.x + photo.width, 0);
      expect(button.width).toBeGreaterThanOrEqual(48);
    }
  });

  test('opens on the photo whose button was clicked, larger', async ({
    page,
  }) => {
    await open(page, DECK);
    await expect(lightbox(page)).not.toHaveAttribute('open', '');

    await zoom(page, 2).click();

    await expect(lightbox(page)).toHaveAttribute('open', '');
    expect(await lightboxSrc(page)).toContain('IMG_DECK_3');
    expect(await lightboxSrc(page)).toContain('w=1600');
    await expect(page.locator('#pdp-lightbox-count')).toHaveText('3 / 3');
  });

  test('opens when a photo is clicked', async ({ page }) => {
    await open(page, DECK);

    await page.locator('#product-image').click();

    await expect(lightbox(page)).toHaveAttribute('open', '');
    expect(await lightboxSrc(page)).toContain('IMG_DECK_1');
  });

  test('steps with its arrows and the arrow keys', async ({ page }) => {
    await open(page, DECK);
    await zoom(page).click();

    await page.locator('#pdp-lightbox-next').click();
    await expect.poll(() => lightboxSrc(page)).toContain('IMG_DECK_2');
    await expect(page.locator('#pdp-lightbox-count')).toHaveText('2 / 3');

    await page.keyboard.press('ArrowRight');
    await expect.poll(() => lightboxSrc(page)).toContain('IMG_DECK_3');

    await page.keyboard.press('ArrowLeft');
    await expect.poll(() => lightboxSrc(page)).toContain('IMG_DECK_2');
  });

  test('closes with Escape and returns focus to the zoom button', async ({
    page,
  }) => {
    await open(page, DECK);
    await zoom(page, 1).focus();
    await page.keyboard.press('Enter');
    await expect(lightbox(page)).toHaveAttribute('open', '');

    await page.keyboard.press('Escape');

    await expect(lightbox(page)).not.toHaveAttribute('open', '');
    await expect(zoom(page, 1)).toBeFocused();
  });

  test('closes with the close button', async ({ page }) => {
    await open(page, DECK);
    await zoom(page).click();

    await page.locator('#pdp-lightbox-close').click();

    await expect(lightbox(page)).not.toHaveAttribute('open', '');
  });

  test('closes when the dimmed area around the image is clicked', async ({
    page,
  }) => {
    await open(page, DECK);
    await zoom(page).click();

    await page.mouse.click(5, 300); // far left, clear of the image and buttons

    await expect(lightbox(page)).not.toHaveAttribute('open', '');
  });

  test('works for a single image: no arrows or counter', async ({ page }) => {
    await open(page, TEE);
    await zoom(page).click();

    await expect(lightbox(page)).toHaveAttribute('open', '');
    expect(await lightboxSrc(page)).toContain('IMG_TEE_BLACK');
    await expect(page.locator('#pdp-lightbox-prev')).toBeHidden();
    await expect(page.locator('#pdp-lightbox-next')).toBeHidden();
    await expect(page.locator('#pdp-lightbox-count')).toBeHidden();
  });

  test('shows the image for the selected color', async ({ page }) => {
    await open(page, TEE);
    await page
      .locator(
        '.attribute-button[data-attribute-type="color"][data-attribute-value="White"]'
      )
      .click();
    await expect
      .poll(async () => (await sources(page))[0])
      .toContain('IMG_TEE_WHITE');

    await zoom(page).click();

    expect(await lightboxSrc(page)).toContain('IMG_TEE_WHITE');
  });
});

test.describe('PDP photos without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('are all there, with no dead zoom buttons', async ({ page }) => {
    await page.goto(pdp(DECK));

    await expect(photos(page)).toHaveCount(3);
    await expect(page.locator('#product-image')).toBeVisible();
    await expect(zoom(page)).toBeHidden();
  });
});

test.describe('PDP photos and the panel', () => {
  test('start below the header, not under it', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`/product/${DECK.id}`);

    const header = (await page.locator('#site-header').boundingBox())!;
    const photos = (await page.locator('#photo-stack').boundingBox())!;

    expect(Math.round(photos.y)).toBeGreaterThanOrEqual(
      Math.round(header.y + header.height)
    );
  });

  test('the zoom viewer reports which photo it shows', async ({ page }) => {
    await page.goto(`/product/${DECK.id}`);

    await expect(page.locator('#pdp-lightbox-count')).toHaveAttribute(
      'role',
      'status'
    );
  });

  // No stub product has colors with different photo counts, so the page's data
  // is given uneven sets on the way in: white has one photo, black keeps four
  test('a color with fewer photos keeps the chips on screen', async ({
    page,
  }) => {
    await page.route(`**/product/${TEE.id}`, async (route) => {
      const response = await route.fetch();
      const photo = (n: number) =>
        `https://items-images-sandbox.s3.amazonaws.com/uneven-${n}.jpg`;
      const body = (await response.text()).replace(
        /(id="variation-data" value=")([^"]*)(")/,
        (_all, before: string, value: string, after: string) => {
          const data = JSON.parse(
            value.replace(/&(quot|#34);/g, '"').replace(/&(amp|#38);/g, '&')
          );
          for (const v of data.variations) {
            v.images =
              v.attributes.color === 'White'
                ? [photo(9)]
                : [photo(1), photo(2), photo(3), photo(4)];
          }
          const json = JSON.stringify(data)
            .replace(/&/g, '&amp;')
            .replace(/"/g, '&quot;');
          return before + json + after;
        }
      );
      await route.fulfill({ response, body });
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`/product/${TEE.id}`);
    await expect(page.locator('#photo-stack [data-photo]')).toHaveCount(3);
    await page.evaluate(() =>
      window.scrollTo({ top: 1400, behavior: 'instant' })
    );
    const white = page.locator(
      '.attribute-button[data-attribute-value="White"]'
    );
    await expect(white).toBeInViewport();

    await white.click();

    await expect(page.locator('#photo-stack [data-photo]')).toHaveCount(0);
    await expect(white).toBeInViewport();
  });
});
