import {
  test,
  expect,
  type Cookie,
  type Locator,
  type Page,
} from '@playwright/test';
import {
  ADMIN_TEST_TYLER_PASSWORD,
  loginAsAdmin,
  uniqueClientIp,
} from './helpers/admin';

/**
 * The admin section against the Square stub (see playwright.stub.config.ts).
 *
 * The stub serves three fixed orders (e2e/fixtures/square-orders.mjs): a
 * shipment awaiting shipping (Ada Shipper), a pickup (Pat Pickup) and a
 * completed shipment (Cory Complete). Settings pages read Netlify Blobs, which
 * do not exist in dev, so they render their defaults; no admin state is
 * written by these specs.
 *
 * This is the regression net for the admin rework (plans 240-248): login,
 * every page renders, and the three order lists show the right orders.
 */

/**
 * Every admin page that renders content, i.e. all of `src/pages/admin` except
 * `login` and the redirect stubs (`OLD_URLS` below). Keep in step with the files
 * there; the navigation unit test checks the same set against the nav tree.
 */
const ADMIN_PAGES = [
  '/admin',
  '/admin/activity',
  '/admin/guide',
  '/admin/shop',
  '/admin/orders/shipping',
  '/admin/orders/pickups',
  '/admin/orders/archive',
  '/admin/orders/search',
  '/admin/orders/back-in-stock',
  '/admin/storefront/hours',
  '/admin/storefront/banner',
  '/admin/storefront/info',
  '/admin/storefront/policies',
  '/admin/content/posts',
  '/admin/content/sku-reference',
  '/admin/content/event-reference',
  '/admin/content/news-setup',
  '/admin/content/wordpress-demo',
  '/admin/content/styleguide',
  '/admin/help/products',
  '/admin/help/square',
  '/admin/help/wordpress',
];

/**
 * Pages that already render more than one <h1> (recorded 2026-11-29 at commit
 * aece013). A ratchet, not a goal: the smoke test requires exactly one <h1>
 * everywhere else, and at least one on these. Remove an entry when its page is
 * fixed.
 */
const MULTIPLE_H1 = new Set([
  '/admin/content/event-reference',
  '/admin/content/wordpress-demo',
]);

/**
 * The page must not scroll sideways. On failure the message names the elements
 * that stick out past the right edge (those inside an `overflow-x-auto` row are
 * expected and clipped; the ones that are not clipped are the culprit).
 */
async function expectNoSidewaysScroll(page: Page) {
  const { overflow, wide } = await page.evaluate(() => ({
    overflow: document.documentElement.scrollWidth - window.innerWidth,
    wide: [...document.querySelectorAll('body *')]
      .filter((el) => el.getBoundingClientRect().right > window.innerWidth)
      .slice(0, 8)
      .map(
        (el) =>
          `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 40)}`
      ),
  }));
  expect(
    overflow,
    `wider than the screen: ${wide.join(' | ')}`
  ).toBeLessThanOrEqual(0);
}

/** Order rows start closed: tap the line to get at what is inside. */
const openRow = (row: Locator) => row.locator('summary').click();

test.describe('admin: signing in', () => {
  test('an unauthenticated visit is sent to login and remembers where it was going', async ({
    page,
  }) => {
    await page.goto('/admin/orders/shipping');
    await expect(page).toHaveURL(
      /\/admin\/login\?from=%2Fadmin%2Forders%2Fshipping/
    );
    await expect(
      page.getByRole('heading', { name: 'Admin Access' })
    ).toBeVisible();
  });

  test('a wrong password shows an error and stays on login', async ({
    page,
  }) => {
    await page.context().setExtraHTTPHeaders({
      'x-nf-client-connection-ip': uniqueClientIp(),
    });
    await page.goto('/admin/login');
    await page.getByLabel('Password').fill('not-the-password');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/admin\/login/);
    await expect(page.getByText('Incorrect password')).toBeVisible();
  });

  test('the right password lands on the dashboard', async ({ page }) => {
    await page.context().setExtraHTTPHeaders({
      'x-nf-client-connection-ip': uniqueClientIp(),
    });
    await page.goto('/admin/login');
    await page.getByLabel('Password').fill('e2e-admin-password');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/admin$/);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Today' })
    ).toBeVisible();
  });
});

test.describe('admin: signed in', () => {
  // One login for the describe (the endpoint rate-limits attempts); each test
  // gets the session cookie in its own fresh context.
  let cookies: Cookie[];

  test.beforeAll(async ({ browser, baseURL }) => {
    const context = await browser.newContext({ baseURL });
    const page = await context.newPage();
    await loginAsAdmin(page, baseURL!);
    cookies = await context.cookies();
    await context.close();
  });

  test.beforeEach(async ({ context }) => {
    await context.addCookies(cookies);
  });

  test('every admin page renders with a heading and no console errors', async ({
    page,
  }) => {
    test.setTimeout(180_000);

    // The stub's item photos have no file behind them
    await page.route('**/.netlify/images?**', (route) =>
      route.fulfill({
        contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>',
      })
    );

    const problems: string[] = [];
    let current = '';
    page.on('pageerror', (err) =>
      problems.push(`${current}: pageerror: ${err.message}`)
    );
    page.on('console', (msg) => {
      if (msg.type() === 'error')
        problems.push(`${current}: console: ${msg.text()}`);
    });

    for (const path of ADMIN_PAGES) {
      current = path;
      const response = await page.goto(path);
      expect(response?.status(), `${path} status`).toBe(200);
      await expect(page, `${path} stayed signed in`).toHaveURL(
        new RegExp(`${path}$`)
      );

      const h1s = await page.locator('h1').count();
      if (MULTIPLE_H1.has(path)) {
        expect(h1s, `${path} <h1> count`).toBeGreaterThanOrEqual(1);
      } else {
        expect(h1s, `${path} <h1> count`).toBe(1);
      }
    }

    expect(problems, 'console errors').toEqual([]);
  });

  test('shipping lists the shipment order and search filters it', async ({
    page,
  }) => {
    await page.goto('/admin/orders/shipping');
    const ada = page.locator('.order-row').filter({ hasText: 'Ada Shipper' });
    await expect(ada).toBeVisible();
    // Beside the list, the first order is already open
    await expect(ada).toHaveAttribute('open');
    await expect(ada).toContainText('Leave on the porch');
    await expect(ada).toContainText('Test Tee — Black, M');
    await expect(ada).toContainText('Test Deck — 8.25');
    // A photo where Square has one for what was bought
    await expect(ada.locator('[data-line] img')).toHaveCount(1);
    await expect(
      ada.locator('[data-line]').first().locator('img')
    ).toHaveAttribute('src', /\.netlify\/images\?url=/);
    await expect(page.getByText('Pat Pickup')).toHaveCount(0);
    await expect(page.getByText('Cory Complete')).toHaveCount(0);

    await page.getByLabel('Search orders').fill('zzz-no-such-customer');
    await expect(ada).toBeHidden();
    await expect(page.getByText('No orders match your search.')).toBeVisible();

    await page.getByLabel('Search orders').fill('ada');
    await expect(ada).toBeVisible();
  });

  test('on a phone an order takes the whole screen, and Back returns', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto('/admin/orders/shipping');
    await page.waitForLoadState('load');
    const ada = page.locator('.order-row').filter({ hasText: 'Ada Shipper' });
    await expect(ada).not.toHaveAttribute('open');

    await openRow(ada);
    const sheet = page.getByRole('dialog', { name: 'Order for Ada Shipper' });
    await expect(
      sheet.getByRole('button', { name: 'Mark shipped and email' })
    ).toBeInViewport();
    await expect(page.locator('body > header')).toBeHidden();

    await sheet.getByRole('button', { name: 'Back to orders' }).click();
    await expect(ada).not.toHaveAttribute('open');
    await expect(page.locator('body > header')).toBeVisible();
    await expect(page).toHaveURL(/\/admin\/orders\/shipping$/);

    // The browser's own Back closes it too
    await openRow(ada);
    await expect(sheet).toBeVisible();
    await page.goBack();
    await expect(ada).not.toHaveAttribute('open');
    await expect(page).toHaveURL(/\/admin\/orders\/shipping$/);
  });

  test('pickups lists the pickup order with its action', async ({ page }) => {
    await page.goto('/admin/orders/pickups');
    const pat = page.locator('.order-row').filter({ hasText: 'Pat Pickup' });
    await expect(pat).toBeVisible();
    await expect(pat).toContainText('Coming after work');
    await expect(pat).toContainText('Test Wheels — 54mm');
    await openRow(pat);
    await expect(
      pat.getByRole('button', { name: 'Mark as picked up' })
    ).toBeVisible();
    await expect(page.getByText('Ada Shipper')).toHaveCount(0);
  });

  test('archive lists the completed order only', async ({ page }) => {
    await page.goto('/admin/orders/archive');
    const cory = page
      .locator('.order-row')
      .filter({ hasText: 'Cory Complete' });
    await expect(cory).toBeVisible();
    await expect(cory).toContainText('Test Bearings');
    await expect(cory).not.toContainText('Regular');
    await expect(page.getByText('Ada Shipper')).toHaveCount(0);
    await expect(page.getByText('Pat Pickup')).toHaveCount(0);
  });

  test('archive says when it shipped, apart from when it was ordered (plan 251)', async ({
    page,
  }) => {
    await page.goto('/admin/orders/archive');
    const cory = page
      .locator('.order-row')
      .filter({ hasText: 'Cory Complete' });
    await expect(cory).toContainText('Ordered Nov 10, 2026');
    await expect(cory).toContainText('Shipped Nov 12, 2026');
  });

  test('archive shows the tracking on file and lets it be corrected in place (plan 240)', async ({
    page,
  }) => {
    await page.goto('/admin/orders/archive');
    const cory = page
      .locator('.order-row')
      .filter({ hasText: 'Cory Complete' });
    await expect(cory.locator('.tracking-on-file')).toHaveText(
      'USPS 9400111899223344556677'
    );

    await openRow(cory);
    const tracking = cory.getByLabel(/^Tracking number for order/);
    await expect(tracking).toHaveValue('9400111899223344556677');
    await expect(cory.getByLabel(/^Carrier for order/)).toHaveValue('USPS');
    await expect(
      cory.getByText('"Update tracking" changes Square only and sends nothing.')
    ).toBeVisible();

    // Typing a UPS-shaped number switches the carrier
    await tracking.fill('1Z999AA10123456784');
    await expect(cory.getByLabel(/^Carrier for order/)).toHaveValue('UPS');

    await cory.getByRole('button', { name: 'Update tracking' }).click();
    await expect(page).toHaveURL(/\/admin\/orders\/archive\?tracking=updated$/);
    await expect(
      page.getByText(
        'Tracking updated in Square. The customer was not emailed.'
      )
    ).toBeVisible();
    // No claim that an email went out
    await expect(page.getByText('confirmation sent')).toHaveCount(0);
  });

  test.describe('failed customer emails (plan 242)', () => {
    // They share one Blobs store (and clear it), so they must not overlap.
    test.describe.configure({ mode: 'serial' });

    async function clearEmailIssues(page: Page, baseURL: string) {
      const list = await page.request.get('/api/admin/retry-failed-emails');
      const { failed } = (await list.json()) as {
        failed: { orderId: string }[];
      };
      for (const f of failed) {
        await page.request.delete('/api/admin/retry-failed-emails', {
          data: { orderId: f.orderId },
          headers: { Origin: new URL(baseURL).origin },
        });
      }
    }

    /** Mark Ada Shipper's order shipped with this tracking number. */
    async function shipAda(page: Page, tracking: string) {
      await page.goto('/admin/orders/shipping');
      const ada = page.locator('.order-row').filter({ hasText: 'Ada Shipper' });
      await openRow(ada);
      await ada.getByLabel(/^Tracking number for order/).fill(tracking);
      await ada.getByRole('button', { name: 'Mark shipped and email' }).click();
      // Plan 243: it now asks first
      await page.locator('#admin-confirm-ok').click();
      // Plan 246: it runs in place. The toast means the request has finished, so
      // a following goto cannot interrupt the POST.
      await expect(page.locator('#admin-toast')).toBeVisible();
    }

    test.beforeEach(async ({ page, baseURL }) => {
      await clearEmailIssues(page, baseURL!);
    });
    test.afterEach(async ({ page, baseURL }) => {
      await clearEmailIssues(page, baseURL!);
    });

    /** The failed-email rows on Today. */
    const failedRow = (page: Page) =>
      page
        .locator('details[data-todo-row]:not(.order-row)')
        .filter({ hasText: 'Ada Shipper' });

    const openFailed = (row: Locator) => row.locator('summary').first().click();

    test('a shipping email that fails is first on Today; Send again sends it and clears it', async ({
      page,
    }) => {
      await page.goto('/admin');
      await expect(failedRow(page)).toHaveCount(0);

      const token = `FAILONCE-${Date.now()}`;
      await shipAda(page, token);

      // The order is shipped, so the card leaves; the toast says what happened
      // and where to go, with no raw error
      const toast = page.locator('#admin-toast');
      await expect(toast).toContainText('Marked shipped: Ada Shipper');
      await expect(toast).toContainText("customer's email did not send");
      await expect(toast).toContainText('from Today');
      await expect(toast).not.toContainText('Resend');
      await expect(toast).not.toContainText('validation_error');
      await expect(
        page.locator('.order-row').filter({ hasText: 'Ada Shipper' })
      ).toHaveCount(0);
      await expect(page).toHaveURL(/\/admin\/orders\/shipping$/);

      await page.goto('/admin');
      await page.waitForLoadState('load');
      const row = failedRow(page);
      await expect(page.locator('[data-todo-row]').first()).toContainText(
        'Ada Shipper, shipping confirmation'
      );
      await expect(row).not.toHaveAttribute('open');
      await openFailed(row);
      await expect(row).toContainText("email address isn't valid");
      await expect(row).toContainText(token);
      await expect(
        row.getByRole('button', {
          name: 'Copy email address for Ada Shipper',
        })
      ).toContainText('ada.shipper@example.com');
      // The raw error is behind a disclosure, not the default view
      await expect(row.locator('pre')).toBeHidden();
      await row.getByText('Show error details').click();
      await expect(row.locator('pre')).toContainText('validation_error');

      await row.getByRole('button', { name: 'Send again' }).click();
      await expect(row).toHaveCount(0);
      await expect(page.locator('#admin-toast')).toContainText(
        'Email sent to Ada Shipper.'
      );

      // Gone for good, not just hidden
      await page.reload();
      await expect(failedRow(page)).toHaveCount(0);
    });

    test('a retry that fails again keeps the row open and says why; Mark as handled clears it without sending', async ({
      page,
    }) => {
      await shipAda(page, `FAILALWAYS-${Date.now()}`);
      await page.setViewportSize({ width: 375, height: 812 });
      await page.goto('/admin');
      await page.waitForLoadState('load');
      const row = failedRow(page);
      await openFailed(row);
      await expectNoSidewaysScroll(page);

      await row.getByRole('button', { name: 'Send again' }).click();
      await expect(row.getByRole('alert')).toContainText(
        "email address isn't valid"
      );
      await expect(row).toHaveAttribute('open', '');
      await expect(
        row.getByRole('button', { name: 'Send again' })
      ).toBeEnabled();

      // It asks first: Cancel keeps the record, confirming clears it
      await row.getByRole('button', { name: 'Mark as handled' }).click();
      await expect(page.locator('#admin-confirm')).toContainText(
        'removed from this list without being sent'
      );
      await page.locator('#admin-confirm-cancel').click();
      await expect(row).toBeVisible();

      await row.getByRole('button', { name: 'Mark as handled' }).click();
      await page.locator('#admin-confirm-ok').click();
      await expect(row).toHaveCount(0);
      await expect(page.locator('#admin-toast')).toContainText(
        'Marked as handled for Ada Shipper.'
      );
    });

    test('the order on its list says its email did not send and points to Today', async ({
      page,
    }) => {
      await shipAda(page, `FAILALWAYS-${Date.now()}`);
      await page.goto('/admin/orders/shipping');
      const ada = page.locator('.order-row').filter({ hasText: 'Ada Shipper' });
      await expect(ada.locator('summary')).toContainText('Email didn’t send');
      await openRow(ada);
      await ada.getByRole('link', { name: /Send it again on Today/ }).click();
      await expect(page).toHaveURL(/\/admin$/);
      await expect(failedRow(page)).toHaveCount(1);
    });
  });

  test.describe('back in stock, by size', () => {
    // Sending mails everyone waiting on a size, so these must not overlap.
    test.describe.configure({ mode: 'serial' });

    test('a size that is back can be announced from Today, which asks first', async ({
      page,
      request,
      baseURL,
    }) => {
      const stamp = Date.now();
      const response = await request.post('/api/back-in-stock', {
        form: {
          email: `today-${stamp}@example.com`,
          product_id: 'TESTTEE0000000000000000AA',
          variation_id: 'VAR_TEE_BLACK_S',
          product_title: 'Test Tee — Black, S',
        },
        headers: {
          Origin: baseURL!,
          'x-nf-client-connection-ip': `today-${stamp}`,
        },
      });
      expect(response.ok()).toBe(true);

      await page.goto('/admin');
      await page.waitForLoadState('load');
      const row = page
        .locator('[data-todo-row]')
        .filter({ hasText: 'Test Tee — Black, S is back' });
      await expect(row).toContainText('5 in stock');

      const tell = row.getByRole('button', {
        name: /^Email \d+ (person|people)$/,
      });
      await tell.click();
      await expect(page.locator('#admin-confirm')).toContainText(
        'is back in stock?'
      );
      await page.locator('#admin-confirm-cancel').click();
      await expect(row).toBeVisible();

      await tell.click();
      await page.locator('#admin-confirm-ok').click();
      await expect(page).toHaveURL(/\/admin\?sent=\d+$/);
      await expect(
        page.getByRole('status').filter({ hasText: 'back in stock' })
      ).toBeVisible();
      await expect(row).toHaveCount(0);
    });

    test('only an in-stock size can be announced, and only to its own people', async ({
      page,
      request,
      baseURL,
    }) => {
      // Test Tee in the stub catalog: Black/S in stock, Black/M sold out
      const stamp = Date.now();
      const waiting = [
        { variationId: 'VAR_TEE_BLACK_S', size: 'Black, S' },
        { variationId: 'VAR_TEE_BLACK_M', size: 'Black, M' },
      ].map((v) => ({
        ...v,
        email: `bis-${v.variationId}-${stamp}@example.com`,
      }));

      for (const [i, person] of waiting.entries()) {
        const response = await request.post('/api/back-in-stock', {
          form: {
            email: person.email,
            product_id: 'TESTTEE0000000000000000AA',
            variation_id: person.variationId,
            product_title: `Test Tee — ${person.size}`,
          },
          headers: {
            Origin: baseURL!,
            'x-nf-client-connection-ip': `bis-${stamp}-${i}`,
          },
        });
        expect(response.ok()).toBe(true);
      }
      const [inStock, soldOut] = waiting;

      // The summaries are cached in memory, which a signup clears
      await page.goto('/admin/orders/back-in-stock');
      await page.waitForLoadState('load');
      const card = (email: string) =>
        page.locator('.bis-card').filter({ hasText: email });
      const send = (email: string) =>
        card(email).getByRole('button', {
          name: /^Email \d+ (person|people)$/,
        });

      await expect(card(inStock.email)).toContainText('5 in stock');
      await expect(card(soldOut.email)).toContainText('Out of Stock');
      await openRow(card(inStock.email));
      await openRow(card(soldOut.email));
      await expect(send(soldOut.email)).toBeDisabled();

      await send(inStock.email).click();
      await page.locator('#admin-confirm-ok').click();
      await expect(page).toHaveURL(/back-in-stock\?sent=/);
      await expect(card(inStock.email)).toHaveCount(0);
      await expect(card(soldOut.email)).toHaveCount(1);

      // Leave nothing behind
      await page.waitForLoadState('load');
      const removed = page.waitForResponse('**/api/admin/remove-back-in-stock');
      await openRow(card(soldOut.email));
      await card(soldOut.email)
        .getByRole('button', { name: /^Stop waiting/ })
        .click();
      expect((await removed).ok()).toBe(true);
    });
  });

  test.describe('admin kit (plan 245)', () => {
    test('a saved confirmation clears itself and leaves the URL', async ({
      page,
    }) => {
      await page.clock.install();
      await page.goto('/admin/storefront/info?saved=1');
      const flash = page.getByRole('status').filter({ hasText: 'saved' });
      await expect(flash).toBeVisible();

      await page.clock.fastForward(5000);
      await expect(flash).toHaveCount(0);
      await expect(page).toHaveURL(/\/admin\/storefront\/info$/);
    });

    test('an error stays, with its URL, however long the page is open', async ({
      page,
    }) => {
      await page.clock.install();
      await page.goto('/admin/storefront/info?error=duplicate');
      const flash = page.getByRole('alert').filter({
        hasText: 'already listed',
      });
      await expect(flash).toBeVisible();

      await page.clock.fastForward(60_000);
      await expect(flash).toBeVisible();
      await expect(page).toHaveURL(/error=duplicate$/);
    });

    test('a labelled field is wired to its label and its hint', async ({
      page,
    }) => {
      await page.goto('/admin/storefront/banner');
      const link = page.getByLabel('Link when tapped (optional)');
      await expect(link).toHaveAttribute('type', 'url');
      const hintId = await link.getAttribute('aria-describedby');
      expect(hintId).toBe('banner-link-hint');
      await expect(page.locator(`#${hintId}`)).toContainText('https://');
      // The message box is a textarea behind the same component
      await expect(page.getByLabel('Message')).toHaveJSProperty(
        'tagName',
        'TEXTAREA'
      );
    });

    test('the shared toast shows, runs its action once, and closes', async ({
      page,
    }) => {
      await page.goto('/admin');
      await page.waitForLoadState('load');
      await expect(page.locator('#admin-toast')).toBeHidden();

      await page.evaluate(async () => {
        const w = window as unknown as { __undone: number };
        w.__undone = 0;
        const toast = await import('/src/scripts/adminToast.ts');
        toast.showToast({
          message: '2 subscribers removed',
          actionLabel: 'Undo',
          onAction: () => {
            w.__undone += 1;
          },
        });
      });
      const toast = page.locator('#admin-toast');
      await expect(toast).toBeVisible();
      await expect(toast).toContainText('2 subscribers removed');

      await toast.getByRole('button', { name: 'Undo' }).click();
      await expect(toast).toBeHidden();
      expect(
        await page.evaluate(
          () => (window as unknown as { __undone: number }).__undone
        )
      ).toBe(1);
    });

    test('a Save button is a submit button, once', async ({ page }) => {
      // A literal type="button" ahead of the caller's type="submit" would make
      // the browser ignore the second one and the form would never submit.
      await page.goto('/admin/storefront/info');
      const html = await page
        .getByRole('button', { name: 'Save shop info' })
        .evaluate((el) => el.outerHTML);
      expect(html.match(/\btype=/g)).toHaveLength(1);
      expect(html).toContain('type="submit"');
    });

    test('buttons are at least 44px tall on a phone', async ({ page }) => {
      await page.setViewportSize({ width: 375, height: 812 });
      await page.goto('/admin/storefront/info');
      const save = page.getByRole('button', { name: 'Save shop info' });
      const box = await save.boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(44);
    });
  });

  test.describe('Storefront (plan 248)', () => {
    test('every old URL is a permanent redirect to its new home, query string included', async ({
      page,
    }) => {
      const moved: Record<string, string> = {
        '/admin/settings/hours': '/admin/storefront/hours',
        '/admin/settings/contact': '/admin/storefront/info',
        '/admin/settings/social': '/admin/storefront/info',
        '/admin/settings/navigation': '/admin/shop',
        '/admin/storefront/navigation': '/admin/shop',
        '/admin/notifications/shop-status': '/admin/storefront/hours',
        '/admin/notifications/banner': '/admin/storefront/banner',
        '/admin/notifications/back-in-stock': '/admin/orders/back-in-stock',
        '/admin/notifications': '/admin/orders/back-in-stock',
        '/admin/back-in-stock': '/admin/orders/back-in-stock',
        '/admin/performance': '/admin',
        '/admin/performance/core-vitals': '/admin',
        '/admin/help/orders': '/admin',
        '/admin/help/notifications': '/admin',
        '/admin/orders/email-issues': '/admin',
        '/admin/help/settings': '/admin',
      };
      for (const [from, to] of Object.entries(moved)) {
        const res = await page.request.get(`${from}?saved=1`, {
          maxRedirects: 0,
        });
        expect(res.status(), from).toBe(301);
        expect(res.headers()['location'], from).toBe(`${to}?saved=1`);
      }
    });

    test('Hours and status is one page: what customers see, hours, override, holidays', async ({
      page,
    }) => {
      await page.goto('/admin/storefront/hours');
      await expect(page.locator('#storefront-live-status')).toContainText(
        /Open now|Closed|Forced/
      );
      await expect(
        page.locator('#storefront-live-status').locator('..')
      ).toContainText(/Customers see: \S/);
      // The three sections, in the order Tyler thinks about them
      const titles = ['Right now', 'Every week', 'Holidays'];
      const tops: number[] = [];
      for (const title of titles) {
        const el = page.getByRole('heading', { name: title, exact: true });
        await expect(el).toBeVisible();
        tops.push((await el.boundingBox())!.y);
      }
      expect([...tops].sort((x, y) => x - y)).toEqual(tops);
    });

    test('hours: a day that closes before it opens is stopped, and the server says which', async ({
      page,
      baseURL,
    }) => {
      await page.goto('/admin/storefront/hours');
      // Monday and Tuesday are closed in the seed schedule: take a day that is open
      const row = page
        .locator('.hours-row')
        .filter({ has: page.locator('.hours-toggle:checked') })
        .first();
      await row.locator('summary').click();
      await row.locator('.hours-open').fill('18:00');
      await row.locator('.hours-close').fill('09:00');
      const posts: string[] = [];
      page.on('request', (r) => {
        if (r.method() === 'POST') posts.push(r.url());
      });
      await page.getByRole('button', { name: 'Save hours' }).click();
      // The browser stops it before any request
      await expect(page).toHaveURL(/\/admin\/storefront\/hours$/);
      expect(posts).toHaveLength(0);
      await expect(
        await row
          .locator('.hours-close')
          .evaluate((el) => (el as HTMLInputElement).validationMessage)
      ).toBe('Closing time must be after opening time');

      // And the server refuses the same thing sent without a browser's help
      const res = await page.request.post('/api/admin/hours', {
        form: {
          isOpen_Tuesday: 'on',
          open_Tuesday: '19:00',
          close_Tuesday: '11:00',
        },
        headers: { Origin: new URL(baseURL!).origin },
        maxRedirects: 0,
      });
      expect(res.status()).toBe(302);
      const location = res.headers()['location'];
      expect(location).toContain('error=close-before-open');
      await page.goto(location);
      await expect(
        page.getByRole('alert').filter({ hasText: 'Hours not saved' })
      ).toContainText('Tuesday');
    });

    test("copy to open days hands one day's times to the others", async ({
      page,
    }) => {
      await page.goto('/admin/storefront/hours');
      const rows = page.locator('.hours-row');
      const first = rows
        .filter({ has: page.locator('.hours-toggle:checked') })
        .first();
      await first.locator('summary').click();
      await first.locator('.hours-open').fill('08:15');
      await first.locator('.hours-close').fill('16:45');
      await first.getByRole('button', { name: 'Copy to open days' }).click();
      const count = await rows.count();
      let copied = 0;
      for (let i = 0; i < count; i++) {
        const r = rows.nth(i);
        if (
          (await r.getAttribute('data-day')) ===
          (await first.getAttribute('data-day'))
        )
          continue;
        if (await r.locator('.hours-toggle').isChecked()) {
          await expect(r.locator('.hours-open')).toHaveValue('08:15');
          await expect(r.locator('.hours-close')).toHaveValue('16:45');
          copied++;
        }
      }
      expect(copied).toBeGreaterThan(0);
    });

    test('each day is a row that says its hours and opens to change them', async ({
      page,
    }) => {
      await page.goto('/admin/storefront/hours');
      const rows = page.locator('details.hours-row');
      await expect(rows).toHaveCount(7);
      await expect(page.locator('details.hours-row[open]')).toHaveCount(0);
      const open = rows
        .filter({ has: page.locator('.hours-toggle:checked') })
        .first();
      // Held by name: "the first open day" is another row once this one is off
      const day = await open.getAttribute('data-day');
      const row = page.locator(`details.hours-row[data-day="${day}"]`);
      await expect(row.locator('[data-day-summary]')).toHaveText(/ to /);
      await row.locator('summary').click();
      await row.getByRole('switch').uncheck();
      await expect(row.locator('[data-day-summary]')).toHaveText('Closed');
    });

    test('hours: a wrong time inside a closed row opens it instead of failing quietly', async ({
      page,
    }) => {
      await page.goto('/admin/storefront/hours');
      await page.waitForLoadState('load');
      const row = page
        .locator('details.hours-row')
        .filter({ has: page.locator('.hours-toggle:checked') })
        .first();
      await row.locator('summary').click();
      await row.locator('.hours-open').fill('18:00');
      await row.locator('.hours-close').fill('09:00');
      await row.locator('summary').click();
      await expect(row).not.toHaveAttribute('open', '');
      await page.getByRole('button', { name: 'Save hours' }).click();
      await expect(row).toHaveAttribute('open', '');
    });

    test('the admin can be added to a phone home screen, and only the admin', async ({
      page,
      request,
    }) => {
      await page.goto('/admin');
      await expect(page.locator('link[rel="manifest"]')).toHaveAttribute(
        'href',
        '/admin.webmanifest'
      );
      const icon = await page
        .locator('link[rel="apple-touch-icon"]')
        .getAttribute('href');
      const png = await request.get(icon!);
      expect(png.headers()['content-type']).toBe('image/png');
      // A PNG's size is in its header
      const bytes = await png.body();
      expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([
        180, 180,
      ]);

      // Fetched without the sign-in cookie, as a browser fetches a manifest
      const manifest = await (await request.get('/admin.webmanifest')).json();
      expect(manifest).toMatchObject({
        start_url: '/admin',
        display: 'standalone',
      });
      for (const { src } of manifest.icons) {
        expect((await request.get(src)).ok(), src).toBe(true);
      }

      await page.goto('/');
      await expect(page.locator('link[rel="manifest"]')).toHaveCount(0);
    });

    test('the banner page says whether it is showing, previews, and counts', async ({
      page,
    }) => {
      await page.goto('/admin/storefront/banner');
      const state = page.locator('#banner-state');
      await expect(state).toContainText(/Live now|Not showing/);
      const text = page.getByLabel('Message');
      // Nothing saved yet: truly empty, not a few spaces and a line break
      await expect(text).toHaveValue('');
      await expect(page.locator('#banner-count')).toHaveText('0 / 200');
      await text.fill('');
      await expect(page.locator('#banner-preview')).toBeHidden();
      await expect(page.locator('#banner-count')).toHaveText('0 / 200');

      await text.fill('Open late on Friday');
      await expect(page.locator('#banner-preview')).toBeVisible();
      await expect(page.locator('#banner-preview-text')).toHaveText(
        'Open late on Friday'
      );
      await expect(page.locator('#banner-count')).toHaveText('19 / 200');
      await expect(page.locator('#banner-count').locator('..')).toContainText(
        '19 / 200 · Links'
      );

      const show = page.getByLabel('Show on the site');
      await show.uncheck();
      await expect(state).toHaveText('Not showing: switched off');
      await show.check();
      await expect(state).toHaveText('Live now');

      await page.getByLabel('Stops showing on').fill('2020-01-01');
      await expect(state).toHaveText('Not showing: expired on January 1');
    });

    test('Shop info has the contact card and the social card on one page', async ({
      page,
    }) => {
      await page.goto('/admin/storefront/info');
      await expect(page.getByLabel('Business name')).toBeVisible();
      await expect(
        page.getByRole('heading', { name: 'Social profiles' })
      ).toBeVisible();
      await expect(
        page.getByText('Add a profile', { exact: true })
      ).toBeVisible();
      await expect(
        page.getByRole('button', { name: 'Save shop info' })
      ).toBeVisible();
    });
  });

  test.describe('saving and removing on Storefront pages', () => {
    // One blob holds every social link, so these run one at a time and take out
    // what they add.
    test.describe.configure({ mode: 'serial' });

    const drop = (page: Page, baseURL: string) =>
      page.request.post('/api/admin/social', {
        form: { action: 'remove', platform: 'linkedin' },
        headers: { Origin: new URL(baseURL).origin },
        maxRedirects: 0,
      });
    test.beforeEach(async ({ page, baseURL }) => drop(page, baseURL!));
    test.afterEach(async ({ page, baseURL }) => drop(page, baseURL!));

    test('adding a profile keeps the shop details typed but not saved, and removing it can be undone', async ({
      page,
    }) => {
      await page.goto('/admin/storefront/info');
      await page.waitForLoadState('load');
      const name = page.getByLabel('Business name');
      await name.fill('Typed but not saved');
      await page.locator('#add-profile summary').click();
      await page.getByLabel('Platform').selectOption('linkedin');
      await page
        .getByLabel('Profile URL')
        .fill('https://www.linkedin.com/company/e2e');
      await page.getByRole('button', { name: 'Add profile' }).click();

      await expect(page).toHaveURL(/saved=social/);
      await expect(name).toHaveValue('Typed but not saved');
      await expect(page.locator('#unsaved-notice')).toContainText(
        'Not saved yet: Shop details.'
      );

      const url = page.getByLabel('linkedin URL');
      const option = page.locator('#add-platform option[value="linkedin"]');
      await expect(option).toBeDisabled();
      await page.locator('[data-undo-row="linkedin"] summary').click();
      await page.getByRole('button', { name: 'Remove linkedin' }).click();
      await expect(url).toHaveCount(0);
      await expect(option).toBeEnabled();
      // In place: what was typed is still there
      await expect(name).toHaveValue('Typed but not saved');

      const toast = page.locator('#admin-toast');
      await expect(toast).toContainText('Removed Linkedin');
      await toast.getByRole('button', { name: 'Undo' }).click();
      await expect(url).toHaveValue('https://www.linkedin.com/company/e2e');
      await page.reload();
      await expect(url).toHaveValue('https://www.linkedin.com/company/e2e');
    });

    test('a banner with no message cannot be switched on', async ({
      page,
      baseURL,
    }) => {
      await page.goto('/admin/storefront/banner');
      await page.waitForLoadState('load');
      await page.getByLabel('Show on the site').check();
      const text = page.getByLabel('Message');
      await text.fill('   ');
      const posts: string[] = [];
      page.on('request', (r) => {
        if (r.method() === 'POST') posts.push(r.url());
      });
      await page.getByRole('button', { name: 'Save banner' }).click();
      expect(
        await text.evaluate(
          (el) => (el as HTMLTextAreaElement).validationMessage
        )
      ).toContain('Write a message');
      expect(posts).toHaveLength(0);

      // And the server refuses the same thing sent without a browser's help
      const res = await page.request.post('/api/admin/banner', {
        form: { text: ' ', active: 'on' },
        headers: { Origin: new URL(baseURL!).origin },
        maxRedirects: 0,
      });
      await page.goto(res.headers()['location']);
      await expect(
        page.getByRole('alert').filter({ hasText: 'Banner not saved' })
      ).toContainText('Write a message');
    });
  });

  test.describe('Today (plan 247)', () => {
    test('lists what needs doing, and shows no developer tooling', async ({
      page,
    }) => {
      const response = await page.goto('/admin');
      // Admin is per person and changes as Tyler works: never cached
      expect(response?.headers()['cache-control']).toBe('private, no-store');
      expect(response?.headers()['netlify-cdn-cache-control']).toBeUndefined();

      await expect(
        page.getByRole('heading', { level: 1, name: 'Today' })
      ).toBeVisible();
      for (const name of ['To do', 'On the site', 'Recent activity']) {
        await expect(page.getByRole('heading', { name })).toBeVisible();
      }
      // Orders to ship come before pick ups
      const titles = await page.locator('[data-todo-row] h3').allTextContents();
      const at = (who: string) => titles.findIndex((t) => t.includes(who));
      expect(at('Ada Shipper')).toBeGreaterThanOrEqual(0);
      expect(at('Pat Pickup')).toBeGreaterThan(at('Ada Shipper'));
      await expect(page.getByText('Nothing waiting.')).toBeHidden();

      // Gone from this page: field data and the tool grid
      const main = page.locator('main');
      await expect(
        page.getByRole('heading', { name: 'Core Web Vitals' })
      ).toHaveCount(0);
      await expect(main).not.toContainText('Admin Tools');
      await expect(main).not.toContainText('Style Guide');
      await expect(page.locator('#cwv-metrics')).toHaveCount(0);
    });

    test('an order opens on Today with the actions of its list', async ({
      page,
    }) => {
      await page.goto('/admin');
      await page.waitForLoadState('load');
      for (const [who, action] of [
        ['Ada Shipper', 'Mark shipped and email'],
        ['Pat Pickup', 'Mark as picked up'],
      ]) {
        const row = page.locator('.order-row').filter({ hasText: who });
        await row.locator('summary').click();
        await expect(row.getByRole('button', { name: action })).toBeVisible();
      }
    });

    test('Recent activity shows the latest few actions, never sign-ins, and links to the rest', async ({
      page,
      baseURL,
    }) => {
      // The shop's default banner saved again: an action with no visible effect
      await page.request.post('/api/admin/banner', {
        form: { text: '', expiresAt: '', linkUrl: '' },
        headers: { Origin: new URL(baseURL!).origin },
        maxRedirects: 0,
      });
      await page.goto('/admin');
      const band = page.locator('[data-today-activity]');
      // Other specs write to the same log at the same time, so which five
      // are shown is not fixed; that there are some, and are not sign-ins, is.
      const rows = band.locator('li');
      expect(await rows.count()).toBeGreaterThan(0);
      expect(await rows.count()).toBeLessThanOrEqual(5);
      await expect(band).not.toContainText('Signed in');
      await expect(
        page.getByRole('link', { name: 'See all activity' })
      ).toHaveAttribute('href', '/admin/activity');
    });

    test('a long activity entry wraps beside its date and name, not under them', async ({
      page,
      baseURL,
    }) => {
      await page.request.post('/api/admin/banner', {
        form: { text: '', expiresAt: '', linkUrl: '' },
        headers: { Origin: new URL(baseURL!).origin },
        maxRedirects: 0,
      });
      for (const [url, rows] of [
        ['/admin', '[data-today-activity] li'],
        ['/admin/activity', '.activity-row'],
      ]) {
        await page.goto(url);
        const spans = page.locator(rows).first().locator('span');
        await spans.nth(2).evaluate((el) => {
          el.textContent = 'Published a very long headline. '.repeat(12);
        });
        const who = (await spans.nth(1).boundingBox())!;
        const summary = (await spans.nth(2).boundingBox())!;
        expect(summary.x, url).toBeGreaterThan(who.x + who.width);
        expect(summary.y, url).toBeLessThan(who.y + who.height);
      }
    });

    test('keeps developer tools as a small link, and no second menu', async ({
      page,
    }) => {
      await page.goto('/admin');
      await expect(page.getByRole('region', { name: 'Jump to' })).toHaveCount(
        0
      );
      await expect(
        page.getByRole('link', { name: /WordPress demo, Style guide/ })
      ).toBeVisible();
    });

    // Shop status specs are in their own serial group below: they change what
    // every visitor to the site sees, so they must not overlap each other.
    test.describe('storefront band', () => {
      test.describe.configure({ mode: 'serial' });

      const reset = async (page: Page, baseURL: string) => {
        await page.request.post('/api/admin/shop-status', {
          form: { action: 'save-override', mode: 'auto' },
          headers: { Origin: new URL(baseURL).origin },
          maxRedirects: 0,
        });
      };
      test.beforeEach(async ({ page, baseURL }) => reset(page, baseURL!));
      test.afterEach(async ({ page, baseURL }) => reset(page, baseURL!));

      test('says whether the shop is open and why, and whether the banner is live', async ({
        page,
      }) => {
        await page.goto('/admin');
        const status = page.locator('#today-shop-status');
        await expect(status).toContainText('(regular hours)');
        await expect(status).toContainText(/Open now|Closed/);
        await expect(page.locator('#today-banner-status')).toHaveText(
          'Banner is off'
        );
        await expect(
          page.getByRole('link', { name: 'Set a banner' })
        ).toBeVisible();
      });

      test('the Sale switch saves as it is flipped and stays on Today', async ({
        page,
      }) => {
        await page.goto('/admin');
        await page.waitForLoadState('load');
        const sale = page.getByRole('switch', { name: 'Show Sale link' });
        const was = await sale.isChecked();

        await sale.click();
        await expect(page.getByText(/^Sale link is (on|off)\./)).toBeVisible();
        await expect(sale).toBeChecked({ checked: !was });

        await page.waitForLoadState('load');
        await sale.click();
        await expect(page.getByText(/^Sale link is (on|off)\./)).toBeVisible();
        await expect(sale).toBeChecked({ checked: was });
      });

      test('Close for today asks first, then closes and comes back to Today; Back to regular hours undoes it', async ({
        page,
        baseURL,
      }) => {
        // Start from a known state whatever the time or day: forced open
        await page.request.post('/api/admin/shop-status', {
          form: { action: 'save-override', mode: 'open' },
          headers: { Origin: new URL(baseURL!).origin },
          maxRedirects: 0,
        });
        await page.goto('/admin');
        const status = page.locator('#today-shop-status');
        await expect(status).toHaveText('Forced open with no end date');

        // It asks first; Cancel changes nothing
        const close = page.getByRole('button', {
          name: 'Close for today',
        });
        await close.click();
        await expect(page.locator('#admin-confirm')).toContainText(
          'Close the shop for today?'
        );
        await page.locator('#admin-confirm-cancel').click();
        await expect(status).toHaveText('Forced open with no end date');

        await close.click();
        await page.locator('#admin-confirm-ok').click();
        await expect(page).toHaveURL(/\/admin\?saved=override$/);
        // Reached by a redirect: the URL changes before the page's scripts have
        // run, and a click before the confirm dialog is wired would post unasked.
        await page.waitForLoadState('load');
        await expect(
          page.getByRole('status').filter({ hasText: 'Customers now see' })
        ).toBeVisible();
        await expect(status).toContainText(/^Forced closed until /);
        // Closing for today is not an open-ended closure
        await expect(status).not.toContainText('no end date');
        await expect(
          page.getByRole('button', { name: 'Close for today' })
        ).toHaveCount(0);

        await page
          .getByRole('button', { name: 'Back to regular hours' })
          .click();
        await page.locator('#admin-confirm-ok').click();
        await expect(status).toContainText('(regular hours)');
        await expect(
          page.getByRole('button', { name: 'Back to regular hours' })
        ).toHaveCount(0);
      });

      // The holiday specs also write the shared shop-status blob, and so does the
      // override above (it saves the whole config): they must not overlap or one
      // can drop the other's change, so they live in this one serial group.
      test.describe('holidays', () => {
        // Holidays are stored for the whole site, so these run one at a time and
        // take out what they add.
        test.describe.configure({ mode: 'serial' });

        // Remove and the fields are inside the holiday's row
        const openRow = async (row: Locator) => {
          const details = row.locator('details');
          if ((await details.getAttribute('open')) === null) {
            await details.locator('summary').click();
          }
        };
        const clean = async (page: Page) => {
          await page.goto('/admin/storefront/hours');
          // Remove runs in place; a click before the script would post the form
          await page.waitForLoadState('load');
          for (;;) {
            const mine = page
              .locator('.holiday-row')
              .filter({ hasText: 'E2E ' })
              .first();
            if ((await mine.count()) === 0) return;
            // A past one sits inside the collapsed group
            const past = page.locator('#past-holidays > summary');
            if ((await past.count()) > 0 && (await mine.isHidden())) {
              await past.click();
            }
            const id = await mine.getAttribute('data-undo-row');
            const gone = page.waitForResponse(
              (r) => r.request().method() === 'POST'
            );
            await openRow(mine);
            await mine
              .getByRole('button', { name: /^Remove/ })
              .click({ force: true });
            await gone;
            await expect(page.locator(`[data-undo-row="${id}"]`)).toHaveCount(
              0
            );
          }
        };
        test.beforeEach(async ({ page }) => clean(page));
        test.afterEach(async ({ page }) => clean(page));

        test('a yearly holiday is a month and a day that exists', async ({
          page,
        }) => {
          await page.goto('/admin/storefront/hours');
          await page.locator('#add-holiday summary').click();
          await page.locator('#add-holiday').getByLabel('Every year').check();
          const month = page.locator('#add-holiday').getByLabel('Month');
          const day = page.getByLabel('Day', { exact: true });
          const days = () => day.locator('option:not([value=""])').count();

          await month.selectOption('April');
          expect(await days()).toBe(30);
          await month.selectOption('February');
          expect(await days()).toBe(29);
          await month.selectOption('December');
          expect(await days()).toBe(31);

          // A day far from today, so the shop is not closed for it right now
          const when = new Date(Date.now() + 100 * 86_400_000);
          await month.selectOption(String(when.getMonth() + 1));
          await day.selectOption(String(when.getDate()));
          await page
            .locator('#add-holiday')
            .getByLabel('Holiday name')
            .fill('E2E yearly');
          await page.getByRole('button', { name: 'Add holiday' }).click();

          await expect(page).toHaveURL(/saved=holiday/);
          const row = page
            .locator('.holiday-row')
            .filter({ hasText: 'E2E yearly' });
          await expect(row).toContainText('Every ');
          await expect(row).toContainText('Annual');
          await expect(row).toContainText('next');
        });

        test('past one-time holidays are tucked away, upcoming ones come soonest first', async ({
          page,
          baseURL,
        }) => {
          const add = (label: string, date: string) =>
            page.request.post('/api/admin/shop-status', {
              form: { action: 'add-holiday', label, type: 'specific', date },
              headers: { Origin: new URL(baseURL!).origin },
              maxRedirects: 0,
            });
          const year = new Date().getFullYear();
          await add('E2E later', `${year + 2}-03-01`);
          await add('E2E sooner', `${year + 1}-03-01`);
          await add('E2E long gone', '2020-03-01');

          await page.goto('/admin/storefront/hours');
          const upcoming = page.locator('#holiday-list .holiday-row');
          const names = await upcoming
            .locator('summary .font-semibold')
            .allTextContents();
          const mine = names.filter((n) => n.startsWith('E2E'));
          expect(mine).toEqual(['E2E sooner', 'E2E later']);

          const past = page.locator('#past-holidays');
          await expect(past.locator('> summary')).toContainText(/Past \(\d+\)/);
          await expect(past.getByText('E2E long gone')).toBeHidden();
          await past.locator('> summary').click();
          await expect(past.getByText('E2E long gone')).toBeVisible();
          await expect(
            page.locator('#holiday-list').getByText('E2E long gone')
          ).toHaveCount(0);
        });

        test('a short day is listed with its hours, and Undo keeps them', async ({
          page,
        }) => {
          const date = `${new Date().getFullYear() + 1}-04-02`;
          await page.goto('/admin/storefront/hours');
          await page.waitForLoadState('load');
          await page.locator('#add-holiday summary').click();
          await page
            .locator('#add-holiday')
            .getByLabel('Holiday name')
            .fill('E2E short');
          await page
            .locator('#add-holiday')
            .getByLabel('Date', { exact: true })
            .fill(date);
          await page.locator('#add-holiday').getByLabel('Short day').check();
          await page
            .locator('#add-holiday')
            .getByLabel('Opens', { exact: true })
            .fill('10:00');
          await page
            .locator('#add-holiday')
            .getByLabel('Closes', { exact: true })
            .fill('14:00');
          await page.getByRole('button', { name: 'Add holiday' }).click();
          await expect(page).toHaveURL(/saved=holiday/);
          await page.waitForLoadState('load');

          const row = page
            .locator('#holiday-list li')
            .filter({ hasText: 'E2E short' });
          await expect(row).toContainText('10am to 2pm');

          await openRow(row);
          await row.getByRole('button', { name: 'Remove E2E short' }).click();
          await page.getByRole('button', { name: 'Undo' }).click();
          await expect(row).toContainText('10am to 2pm');
          await page.reload();
          await expect(row).toContainText('10am to 2pm');

          await openRow(row);
          await row.getByRole('button', { name: 'Remove E2E short' }).click();
          await expect(row).toHaveCount(0);
          await expect(page.getByText('Removed E2E short')).toBeVisible();
        });

        const addOneDay = (page: Page, baseURL: string, label: string) =>
          page.request.post('/api/admin/shop-status', {
            form: {
              action: 'add-holiday',
              label,
              type: 'specific',
              date: `${new Date().getFullYear() + 1}-04-01`,
            },
            headers: { Origin: new URL(baseURL).origin },
            maxRedirects: 0,
          });

        test('adding a holiday keeps the hours typed but not yet saved', async ({
          page,
        }) => {
          await page.goto('/admin/storefront/hours');
          await page.waitForLoadState('load');
          const opens = page
            .locator('.hours-row')
            .filter({ has: page.locator('.hours-toggle:checked') })
            .first()
            .locator('.hours-open');
          const saved = await opens.inputValue();
          await page
            .locator('.hours-row')
            .filter({ has: page.locator('.hours-toggle:checked') })
            .first()
            .locator('summary')
            .click();
          await opens.fill('09:00');
          await page.locator('#add-holiday summary').click();
          await page
            .getByLabel('Date', { exact: true })
            .fill(`${new Date().getFullYear() + 1}-04-01`);
          await page
            .locator('#add-holiday')
            .getByLabel('Holiday name')
            .fill('E2E kept');
          await page.getByRole('button', { name: 'Add holiday' }).click();

          await expect(page).toHaveURL(/saved=holiday/);
          await expect(opens).toHaveValue('09:00');
          await expect(page.locator('#unsaved-notice')).toContainText(
            'Not saved yet: Weekly hours.'
          );
          await expect(
            page.locator('#add-holiday').getByLabel('Holiday name')
          ).toHaveValue('');
          // Kept on the screen only: nothing saved the hours
          await page.reload();
          await expect(opens).toHaveValue(saved);
        });

        test('a saved holiday can be changed', async ({ page, baseURL }) => {
          await addOneDay(page, baseURL!, 'E2E typo');
          await page.goto('/admin/storefront/hours');
          await page.waitForLoadState('load');
          const row = page.locator('.holiday-row').filter({ hasText: 'E2E ' });
          await openRow(row);
          await expect(row.getByLabel('Holiday name')).toHaveValue('E2E typo');
          await row.getByLabel('Holiday name').fill('E2E fixed');
          await row.getByLabel('Short day').check();
          await row.getByLabel('Opens', { exact: true }).fill('10:00');
          await row.getByLabel('Closes', { exact: true }).fill('14:00');
          await row.getByRole('button', { name: 'Save holiday' }).click();

          await expect(page).toHaveURL(/saved=holiday/);
          await expect(row).toHaveCount(1);
          await expect(row.locator('summary')).toContainText('E2E fixed');
          await expect(row.locator('summary')).toContainText('10am to 2pm');
        });

        test('removing a holiday can be undone, without leaving the page', async ({
          page,
          baseURL,
        }) => {
          await addOneDay(page, baseURL!, 'E2E undo');
          await page.goto('/admin/storefront/hours');
          await page.waitForLoadState('load');
          const row = page
            .locator('.holiday-row')
            .filter({ hasText: 'E2E undo' });
          await openRow(row);
          await page.getByRole('button', { name: 'Remove E2E undo' }).click();
          await expect(row).toHaveCount(0);
          await expect(page).toHaveURL(/\/admin\/storefront\/hours$/);

          const toast = page.locator('#admin-toast');
          await expect(toast).toContainText('Removed E2E undo');
          await toast.getByRole('button', { name: 'Undo' }).click();
          await expect(row).toHaveCount(1);
          await page.reload();
          await expect(row).toHaveCount(1);
        });

        test('without JavaScript, Remove still posts and says so', async ({
          browser,
          page,
          baseURL,
        }) => {
          await addOneDay(page, baseURL!, 'E2E no script');
          const context = await browser.newContext({
            javaScriptEnabled: false,
            baseURL,
            storageState: await page.context().storageState(),
          });
          const plain = await context.newPage();
          await plain.goto('/admin/storefront/hours');
          await plain
            .locator('.holiday-row summary')
            .filter({ hasText: 'E2E no script' })
            .click();
          await plain
            .getByRole('button', { name: 'Remove E2E no script' })
            .click();
          await expect(plain).toHaveURL(/removed=holiday/);
          await expect(plain.getByText('E2E no script')).toHaveCount(0);
          await context.close();
        });
      });
    });
  });

  test.describe('navigation (plan 244)', () => {
    test('each page has its own browser-tab title, "Page - Section"', async ({
      page,
    }) => {
      const titles: Record<string, string> = {
        '/admin': 'Today - El Camino Admin',
        '/admin/activity': 'Recent activity - Today - El Camino Admin',
        '/admin/orders/shipping': 'To ship - Orders - El Camino Admin',
        '/admin/orders/pickups': 'Pick up - Orders - El Camino Admin',
        '/admin/orders/archive': 'Done - Orders - El Camino Admin',
        '/admin/storefront/hours': 'Hours and status - Shop - El Camino Admin',
        '/admin/shop': 'Shop - El Camino Admin',
        '/admin/content/posts': 'Posts - El Camino Admin',
      };
      for (const [path, title] of Object.entries(titles)) {
        await page.goto(path);
        await expect(page, path).toHaveTitle(title);
      }
    });

    test('the section is marked in the top bar and its pages show as tabs', async ({
      page,
    }) => {
      await page.goto('/admin/orders/pickups');
      const bar = page.getByRole('navigation', { name: 'Admin navigation' });
      await expect(bar.getByRole('link', { name: 'Orders' })).toHaveAttribute(
        'aria-current',
        'true'
      );
      await expect(
        bar.getByRole('link', { name: 'Today' })
      ).not.toHaveAttribute('aria-current');

      const tabs = page.getByRole('navigation', { name: 'Orders pages' });
      await expect(tabs.getByRole('link', { name: 'Pick up' })).toHaveAttribute(
        'aria-current',
        'page'
      );
      // To ship and Pick up say how many are waiting
      for (const name of [/^To ship/, /^Waiting$/, /^Done$/]) {
        await expect(tabs.getByRole('link', { name })).toBeVisible();
      }
      await expect(
        tabs.getByRole('link', { name: 'Email issues' })
      ).toHaveCount(0);

      // Waiting keeps its back-in-stock URL and belongs to Orders
      await tabs.getByRole('link', { name: 'Waiting', exact: true }).click();
      await expect(page).toHaveURL(/\/admin\/orders\/back-in-stock$/);
      await expect(
        page
          .getByRole('navigation', { name: 'Admin navigation' })
          .getByRole('link', { name: 'Orders' })
      ).toHaveAttribute('aria-current', 'true');
    });

    test('Today has no tabs; Recent activity opens over it', async ({
      page,
    }) => {
      await page.goto('/admin');
      await expect(
        page.getByRole('navigation', { name: /pages$/ })
      ).toHaveCount(0);
      await page.waitForLoadState('load');
      await page.getByRole('link', { name: 'See all activity' }).click();
      const sheet = page.getByRole('dialog', { name: 'Recent activity' });
      await expect(sheet).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(sheet).toBeHidden();
      await expect(page).toHaveURL(/\/admin$/);
    });

    test('on a phone the four places are a bottom bar, and the rest is under More', async ({
      page,
    }) => {
      await page.setViewportSize({ width: 375, height: 812 });
      await page.goto('/admin/orders/shipping');
      await page.waitForLoadState('load');

      const bar = page.getByRole('navigation', { name: 'Admin sections' });
      await expect(bar.getByRole('link')).toHaveText([
        /Today/,
        /Orders/,
        /Posts/,
        /Shop/,
      ]);
      const orders = bar.getByRole('link', { name: /Orders/ });
      await expect(orders).toHaveAttribute('aria-current', 'true');
      // How many are waiting, filled in after the page loads
      await expect(orders).toContainText(/\d+/);
      const box = (await bar.boundingBox())!;
      expect(box.y + box.height).toBeCloseTo(812, 0);
      await expect(
        page.getByRole('navigation', { name: 'Admin navigation' })
      ).toBeHidden();

      const more = page.getByRole('button', { name: 'More' });
      const signOut = page.getByRole('button', { name: 'Sign out' });
      await expect(signOut).toBeHidden();
      await more.click();
      await expect(more).toHaveAttribute('aria-expanded', 'true');
      await expect(signOut).toBeVisible();
      await expect(
        page.getByRole('link', { name: 'Recent activity' })
      ).toBeVisible();
      await expect(page.getByRole('link', { name: 'View site' })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(signOut).toBeHidden();
      await expect(more).toBeFocused();

      await expectNoSidewaysScroll(page);
    });

    test('on a desktop the four places are in the top bar', async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.goto('/admin');
      await expect(page.getByRole('button', { name: 'More' })).toBeHidden();
      await expect(
        page.getByRole('navigation', { name: 'Admin sections' })
      ).toBeHidden();
      const bar = page.getByRole('navigation', { name: 'Admin navigation' });
      await expect(bar.getByRole('link')).toHaveText([
        /Today/,
        /Orders/,
        /Posts/,
        /Shop/,
      ]);
      await expect(page.getByRole('button', { name: 'Help' })).toBeVisible();
      await expect(page.getByRole('link', { name: 'View site' })).toBeVisible();
      await expect(
        page.getByRole('button', { name: 'Sign out' })
      ).toBeVisible();
    });

    test('the user guide is beside New post on Today, and offers its PDF', async ({
      page,
    }) => {
      await page.goto('/admin');
      await page.getByRole('link', { name: 'User guide' }).click();
      await expect(page).toHaveURL(/\/admin\/guide$/);
      const pdf = page.getByRole('link', { name: 'Print or save PDF' });
      const file = await page.request.get((await pdf.getAttribute('href'))!);
      expect(file.headers()['content-type']).toContain('application/pdf');
    });

    test('Help says what the screen does, and only where there is something to say', async ({
      page,
    }) => {
      await page.goto('/admin/orders/pickups');
      await page.waitForLoadState('load');
      await page.getByRole('button', { name: 'Help' }).click();
      const dialog = page.getByRole('dialog', { name: 'Pick up' });
      await expect(dialog).toContainText('Send ready email tells the customer');
      await dialog.getByRole('button', { name: 'Close' }).click();
      await expect(dialog).toBeHidden();

      await page.goto('/admin/content/styleguide');
      await expect(page.getByRole('button', { name: 'Help' })).toHaveCount(0);
    });

    test('Shop shows what is set, leads to each screen, and each links back', async ({
      page,
    }) => {
      await page.goto('/admin/shop');
      const main = page.getByRole('main');
      await expect(page.locator('#shop-status')).toContainText(
        /Open|Closed|Forced/
      );
      for (const href of [
        '/admin/storefront/hours',
        '/admin/storefront/info',
        '/admin/storefront/policies',
        '/admin/help/square',
      ]) {
        await expect(main.locator(`a[href="${href}"]:visible`)).not.toHaveCount(
          0
        );
      }
    });

    // Reads only: the banner and the rest are shared with tests running beside
    // this one. The redraw after a save is in adminSheet's unit tests.
    test('a settings screen opens in a sheet over Shop', async ({ page }) => {
      await page.goto('/admin/shop');
      await page.waitForLoadState('load');
      const sheet = page.getByRole('dialog', { name: 'Shop info' });
      const inside = page.frameLocator('#admin-sheet iframe');

      await page
        .getByRole('main')
        .getByRole('link', { name: /Shop info/ })
        .click();
      await expect(sheet).toBeVisible();
      await expect(inside.getByLabel('Business name')).toBeVisible();
      // The sheet has the title and the way out, so the page draws neither
      await expect(inside.getByRole('link', { name: 'Shop' })).toBeHidden();
      await expect(page).toHaveURL(/\/admin\/shop$/);

      await sheet.getByRole('button', { name: 'Close' }).click();
      await expect(sheet).toBeHidden();
    });

    test('the Sale switch on Shop saves as it is flipped', async ({ page }) => {
      await page.goto('/admin/shop');
      await page.waitForLoadState('load');
      const sale = page.getByRole('switch', { name: 'Show Sale link' });
      const was = await sale.isChecked();
      // Gone if the page is loaded again
      await page.evaluate(() => (document.body.dataset.stayed = 'yes'));

      await sale.click();
      await expect(page.getByText(/^Sale link is (on|off)\./)).toBeVisible();
      await expect(sale).toBeChecked({ checked: !was });
      await expect(page.locator('body')).toHaveAttribute('data-stayed', 'yes');

      const saved = page.waitForResponse(/sale-visibility|saved=sale/);
      await sale.click();
      await saved;
      await expect(sale).toBeChecked({ checked: was });
      await expect(page.locator('body')).toHaveAttribute('data-stayed', 'yes');
    });

    test('the banner is written and switched on from Shop', async ({
      page,
      baseURL,
    }) => {
      const clear = () =>
        page.request.post('/api/admin/banner', {
          form: { text: '' },
          headers: { Origin: new URL(baseURL!).origin },
          maxRedirects: 0,
        });
      // Another spec may have left words behind, which changes what Shop offers
      await clear();
      await page.goto('/admin/shop');
      await page.waitForLoadState('load');
      const main = page.getByRole('main');
      await main.getByLabel('Message').fill('Jam Saturday');
      // Nothing saved yet, so it is turned on by the same Save
      await main.getByLabel('Turn it on when saved').check();
      await main.getByRole('button', { name: 'Save banner' }).click();

      await expect(page.getByText('Banner is on.')).toBeVisible();
      await expect(main.getByLabel('Message')).toHaveValue('Jam Saturday');
      await expect(main).toContainText('On: “Jam Saturday”');

      // Now there are words, the switch saves by itself, as on a phone
      await page.waitForLoadState('load');
      const show = main.getByRole('switch', { name: 'Show banner' });
      await expect(show).toBeChecked();
      await show.click();
      await expect(page.locator('#admin-toast')).toContainText('Banner is off');
      await expect(show).not.toBeChecked();
      await clear();
    });

    test('on a phone Shop is a list of rows', async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 800 });
      await page.goto('/admin/shop');
      const main = page.getByRole('main');
      await expect(
        main.getByRole('link', { name: /Hours and status/ })
      ).toBeVisible();
      await expect(
        main.getByRole('link', { name: 'Edit hours and holidays' })
      ).toBeHidden();
      await expect(
        main.getByRole('button', { name: 'Save banner' })
      ).toBeHidden();
    });
  });

  test.describe('order lists act in place (plan 246)', () => {
    const adaRow = (page: Page) =>
      page.locator('.order-row').filter({ hasText: 'Ada Shipper' });

    test('a failing action keeps the card, what was typed, and a working button, and says why', async ({
      page,
    }) => {
      await page.goto('/admin/orders/shipping');
      const ada = adaRow(page);
      // Whatever else is listed (the Hide specs may have hidden Hana), the
      // count must not move when the action fails
      const countBefore = await page.locator('#order-count').textContent();
      await openRow(ada);
      const tracking = ada.getByLabel(/^Tracking number for order/);
      await tracking.fill(`FAILUPDATE-${Date.now()}`);
      const typed = await tracking.inputValue();

      await ada.getByRole('button', { name: 'Mark shipped and email' }).click();
      await page.locator('#admin-confirm-ok').click();

      const error = ada.getByRole('alert');
      await expect(error).toContainText('Square would not save this');
      // Square's own words are logged, not shown
      await expect(error).not.toContainText('Stub refused this update');
      await expect(ada).toHaveAttribute('open');
      await expect(tracking).toHaveValue(typed);
      await expect(page.locator('#order-count')).toHaveText(countBefore!);
      await expect(page.locator('#admin-toast')).toBeHidden();
      await expect(page).toHaveURL(/\/admin\/orders\/shipping$/);

      // The button works again: correct the number and it goes through
      const button = ada.getByRole('button', {
        name: 'Mark shipped and email',
      });
      await expect(button).toBeEnabled();
      await tracking.fill('1Z999AA10123456784');
      await button.click();
      await page.locator('#admin-confirm-ok').click();
      await expect(page.locator('#admin-toast')).toContainText(
        'Marked shipped: Ada Shipper'
      );
      await expect(ada).toHaveCount(0);
    });

    test('the last pick up leaves and the empty state takes its place', async ({
      page,
    }) => {
      await page.goto('/admin/orders/pickups');
      const pat = page.locator('.order-row').filter({ hasText: 'Pat Pickup' });
      await expect(pat).toContainText('Ready by');
      await openRow(pat);
      await pat.getByRole('button', { name: 'Mark as picked up' }).click();
      await page.locator('#admin-confirm-ok').click();

      await expect(page.locator('#admin-toast')).toContainText(
        'Marked picked up: Pat Pickup'
      );
      await expect(pat).toHaveCount(0);
      await expect(page.getByText('No pending pick ups')).toBeVisible();
    });

    test('Done filters by type and keeps its newest-first order', async ({
      page,
    }) => {
      await page.goto('/admin/orders/archive');
      await page.waitForLoadState('load');
      await expect(page.locator('#order-sort')).toContainText('Newest first');
      await expect(page.locator('#order-count')).toHaveText('1');
      // Done holds only the newest orders, so its count is not a total
      const tally = page.locator('p', { has: page.locator('#order-count') });
      await expect(tally).toContainText('newest 50 only');
      const types = page.getByRole('group', { name: 'Filter by order type' });
      await types.getByRole('button', { name: 'Picked up' }).click();
      await expect(page.locator('#order-count')).toHaveText('0');
      await expect(
        page.getByText('No orders match your search.')
      ).toBeVisible();
      await types.getByRole('button', { name: 'Shipped' }).click();
      await expect(page.locator('#order-count')).toHaveText('1');
    });

    test('Enter in the search box finds the order in every list', async ({
      page,
    }) => {
      await page.goto('/admin/orders/shipping');
      await page.getByLabel('Search orders').fill('test');
      await page.getByLabel('Search orders').press('Enter');
      await expect(page).toHaveURL(/\/admin\/orders\/search\?q=test$/);
      for (const [list, customer] of [
        ['To ship', 'Ada Shipper'],
        ['Pick up', 'Pat Pickup'],
        ['Done', 'Cory Complete'],
      ]) {
        const group = page.locator('section').filter({
          has: page.getByRole('heading', { name: list, exact: true }),
        });
        await expect(group.locator('.order-row')).toContainText([customer]);
      }
    });

    test('printing gives a packing slip for the box, not the screen', async ({
      page,
    }) => {
      await page.goto('/admin/orders/shipping');
      await page.waitForLoadState('load');
      const slip = adaRow(page).locator('.packing-slip');
      await expect(slip).toBeHidden();

      await page.emulateMedia({ media: 'print' });
      await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));

      await expect(slip).toBeVisible();
      await expect(slip).toContainText('1 Test Street');
      await expect(slip).not.toContainText('ada.shipper@example.com');
      await expect(slip).not.toContainText('$');
      await expect(adaRow(page).locator('summary')).toBeHidden();
      await expect(
        page.getByRole('button', { name: 'Print slips' })
      ).toBeHidden();
    });

    test('a copy button copies, says so, and puts its label back', async ({
      page,
      context,
    }) => {
      await context.grantPermissions(['clipboard-read', 'clipboard-write']);
      await page.goto('/admin/orders/shipping');
      await openRow(adaRow(page));
      const email = adaRow(page).getByRole('button', {
        name: /Copy email address for Ada Shipper/,
      });
      const label = email.locator('[data-copy-label]');
      await email.click();
      await expect(label).toHaveText('Copied!');
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
        'ada.shipper@example.com'
      );
      await expect(label).toHaveText('ada.shipper@example.com');
    });

    test('the shipping address copies too', async ({ page, context }) => {
      await context.grantPermissions(['clipboard-read', 'clipboard-write']);
      await page.goto('/admin/orders/shipping');
      await page.waitForLoadState('load');
      const address = adaRow(page).getByRole('button', {
        name: /Copy address for Ada Shipper/,
      });
      await openRow(adaRow(page));
      const label = address.locator('[data-copy-label]');
      const shown = (await label.innerText()).trim();
      await address.click();
      await expect(label).toHaveText('Copied!');
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
        shown
      );
      expect(shown).toContain('1 Test Street');
    });
  });

  test.describe('confirm before customer-facing actions (plan 243)', () => {
    const dialog = (page: Page) => page.locator('#admin-confirm');

    /** Requests to a path, counted from now on. */
    function countPosts(page: Page, pathPart: string) {
      const seen: string[] = [];
      page.on('request', (r) => {
        if (r.method() === 'POST' && r.url().includes(pathPart))
          seen.push(r.url());
      });
      return seen;
    }

    test('Mark as Shipped asks first, names the order, warns about missing tracking, and Cancel changes nothing', async ({
      page,
    }) => {
      const posts = countPosts(page, '/api/admin/mark-shipped');
      await page.goto('/admin/orders/shipping');
      const ada = page.locator('.order-row').filter({ hasText: 'Ada Shipper' });
      await openRow(ada);
      await ada.getByRole('button', { name: 'Mark shipped and email' }).click();

      await expect(dialog(page)).toBeVisible();
      await expect(dialog(page)).toContainText("Mark Ada Shipper's order #");
      await expect(dialog(page)).toContainText('email the customer');
      await expect(dialog(page)).toContainText(
        'No tracking number. The email will not include tracking.'
      );
      // Cancel has the initial focus, so a stray Enter cannot send an email
      await expect(page.locator('#admin-confirm-cancel')).toBeFocused();

      await page.locator('#admin-confirm-cancel').click();
      await expect(dialog(page)).toBeHidden();
      await expect(page).toHaveURL(/\/admin\/orders\/shipping$/);
      await expect(ada).toBeVisible();
      expect(posts).toHaveLength(0);

      // Escape cancels too
      await ada.getByRole('button', { name: 'Mark shipped and email' }).click();
      await expect(dialog(page)).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(dialog(page)).toBeHidden();
      expect(posts).toHaveLength(0);
    });

    test('with a tracking number there is no warning, and confirming posts exactly once and locks the button', async ({
      page,
    }) => {
      const posts = countPosts(page, '/api/admin/mark-shipped');
      // Slow the response so the page is still there to be inspected
      await page.route('**/api/admin/mark-shipped', async (route) => {
        await new Promise((r) => setTimeout(r, 800));
        await route.continue();
      });

      await page.goto('/admin/orders/shipping');
      const ada = page.locator('.order-row').filter({ hasText: 'Ada Shipper' });
      await openRow(ada);
      await ada
        .getByLabel(/^Tracking number for order/)
        .fill('1Z999AA10123456784');
      await ada.getByRole('button', { name: 'Mark shipped and email' }).click();
      await expect(dialog(page)).toBeVisible();
      await expect(dialog(page)).not.toContainText('No tracking number');

      // Confirm, then look at the button from inside the page: Playwright
      // cannot query a document that is mid-navigation. Then try to submit
      // again the way a second click would.
      const afterConfirm = await page.evaluate(
        () =>
          new Promise<{ lockedBefore: boolean; secondAsksAgain: boolean }>(
            (resolve) => {
              const form =
                document.querySelector<HTMLFormElement>('form[data-confirm]')!;
              const button = form.querySelector<HTMLButtonElement>(
                'button[type="submit"]'
              )!;
              // The dialog closes on the next frame and the lock follows, so
              // wait for the lock itself, not for a fixed time. Give up before
              // the slowed response arrives.
              const check = () => {
                observer.disconnect();
                clearTimeout(giveUp);
                const lockedBefore = button.disabled;
                // A second submit attempt must ask again, not send
                const event = new Event('submit', {
                  bubbles: true,
                  cancelable: true,
                });
                form.dispatchEvent(event);
                resolve({
                  lockedBefore,
                  secondAsksAgain: event.defaultPrevented,
                });
              };
              const observer = new MutationObserver(check);
              observer.observe(button, { attributeFilter: ['disabled'] });
              const giveUp = setTimeout(check, 700);
              document.getElementById('admin-confirm-ok')!.click();
            }
          )
      );
      expect(afterConfirm).toEqual({
        lockedBefore: true,
        secondAsksAgain: true,
      });

      // In place (plan 246): same page, the card leaves, the toast names it
      await expect(page.locator('#admin-toast')).toContainText(
        'Marked shipped: Ada Shipper'
      );
      await expect(ada).toHaveCount(0);
      await expect(page).toHaveURL(/\/admin\/orders\/shipping$/);
      expect(posts).toHaveLength(1);
    });

    test('Mark as Picked Up asks first and says no email is sent', async ({
      page,
    }) => {
      const posts = countPosts(page, '/api/admin/mark-pickedup');
      await page.goto('/admin/orders/pickups');
      const pat = page.locator('.order-row').filter({ hasText: 'Pat Pickup' });
      await openRow(pat);
      await pat.getByRole('button', { name: 'Mark as picked up' }).click();

      await expect(dialog(page)).toBeVisible();
      await expect(dialog(page)).toContainText("Mark Pat Pickup's order #");
      await expect(dialog(page)).toContainText('No email is sent');
      await page.locator('#admin-confirm-cancel').click();
      await expect(pat).toBeVisible();
      expect(posts).toHaveLength(0);
    });

    // The mark is kept in Blobs, which outlives the run: picking Pat up forgets it
    test.afterAll(async ({ browser, baseURL }) => {
      const context = await browser.newContext({ baseURL });
      const page = await context.newPage();
      await loginAsAdmin(page, baseURL!);
      await page.request.post('/api/admin/mark-pickedup', {
        form: { orderId: 'ORDERPICKBBBB2222' },
        headers: { Origin: new URL(baseURL!).origin },
        maxRedirects: 0,
      });
      await context.close();
    });

    test('the ready email goes once, then the same button sends reminders', async ({
      page,
      context,
    }) => {
      const posts = countPosts(page, '/api/admin/send-pickup-reminder');
      const rowOn = (p: typeof page) =>
        p.locator('.order-row').filter({ hasText: 'Pat Pickup' });
      // A second phone, opened before anything was sent
      const stale = await context.newPage();
      await stale.goto('/admin/orders/pickups');
      await stale.waitForLoadState('load');

      await page.goto('/admin/orders/pickups');
      await page.waitForLoadState('load');
      const pat = rowOn(page);
      const send = pat.locator('[data-order-reminder]');
      const tag = pat.locator('[data-ready-tag]');

      await openRow(pat);
      await send.click();
      await expect(dialog(page)).toContainText('Email Pat Pickup that order');
      await page.locator('#admin-confirm-cancel').click();
      expect(posts).toHaveLength(0);
      await expect(send).toHaveText('Send ready email');

      await send.click();
      await page.locator('#admin-confirm-ok').click();
      await expect(page.locator('#admin-toast')).toContainText(
        'Ready email sent to Pat Pickup'
      );
      await expect(send).toHaveText('Send reminder');
      await expect(send).toBeEnabled();
      await expect(tag).toHaveText(/^Told /);
      expect(posts).toHaveLength(1);

      // The stale page still offers the ready email: it is refused
      await openRow(rowOn(stale));
      await rowOn(stale).locator('[data-order-reminder]').click();
      await stale.locator('#admin-confirm-ok').click();
      await expect(rowOn(stale).locator('[data-order-error]')).toContainText(
        'Already told them'
      );
      await expect(rowOn(stale).locator('[data-order-reminder]')).toHaveText(
        'Send reminder'
      );
      await stale.close();

      await send.click();
      await expect(dialog(page)).toContainText('a reminder that order');
      await expect(dialog(page)).toContainText('The ready email went on');
      await page.locator('#admin-confirm-ok').click();
      await expect(page.locator('#admin-toast')).toContainText(
        'Reminder sent to Pat Pickup'
      );
      await expect(tag).toHaveText(/^Reminded /);
      expect(posts).toHaveLength(2);

      // Still marked after a reload
      await page.reload();
      await page.waitForLoadState('load');
      await expect(tag).toHaveText(/^Reminded /);
      await openRow(pat);
      await send.click();
      await expect(dialog(page)).toContainText('The last reminder went on');
      await page.locator('#admin-confirm-cancel').click();
    });

    test('forms and buttons without data-confirm are not interrupted', async ({
      page,
    }) => {
      // The archive tracking correction is idempotent and sends no email
      await page.goto('/admin/orders/archive');
      const cory = page
        .locator('.order-row')
        .filter({ hasText: 'Cory Complete' });
      await openRow(cory);
      await cory.getByRole('button', { name: 'Update tracking' }).click();
      await expect(page).toHaveURL(
        /\/admin\/orders\/archive\?tracking=updated/
      );
      await expect(dialog(page)).toBeHidden();
    });
  });

  test.describe('hiding orders (plan 241)', () => {
    // Hidden state lives in the stub server's local Blobs store, which outlives
    // a run, so every test starts and ends with the order shown.
    test.describe.configure({ mode: 'serial' });

    const HANA = 'ORDERHIDEDDDD4444';
    const showAgain = async (page: Page, baseURL: string) => {
      await page.request.post('/api/admin/undismiss-order', {
        form: { orderId: HANA },
        headers: { Origin: new URL(baseURL).origin },
        maxRedirects: 0,
      });
    };
    test.beforeEach(async ({ page, baseURL }) => {
      await showAgain(page, baseURL!);
    });
    test.afterEach(async ({ page, baseURL }) => {
      await showAgain(page, baseURL!);
    });

    test('Hide asks first, then the order leaves Shipping and Today; Show again brings it back', async ({
      page,
    }) => {
      await page.goto('/admin');
      await expect(page.locator('main')).toContainText('Ship to Hana Hideable');

      await page.goto('/admin/orders/shipping');
      const hana = page
        .locator('.order-row')
        .filter({ hasText: 'Hana Hideable' });
      const hide = hana.getByRole('button', { name: 'Hide from list' });
      await openRow(hana);

      // It asks nothing: the toast offers Undo, which puts it back where it was
      await hide.click();
      await expect(hana).toHaveCount(0);
      await page
        .locator('#admin-toast')
        .getByRole('button', { name: 'Undo' })
        .click();
      await expect(hana).toBeVisible();

      // Hidden in place, with a toast that names it and says how to get it back
      await openRow(hana);
      await hide.click();
      await expect(page.locator('#admin-toast')).toContainText(
        'Hidden: Hana Hideable'
      );
      await expect(page.locator('#admin-toast')).toContainText(
        'Done → Hidden orders'
      );
      await expect(hana).toHaveCount(0);
      await expect(page).toHaveURL(/\/admin\/orders\/shipping$/);
      await expect(
        page.locator('.order-row').filter({ hasText: 'Ada Shipper' })
      ).toBeVisible();

      // Today now agrees with the list
      await page.goto('/admin');
      await expect(page.locator('main')).toContainText('Ship to Ada Shipper');
      await expect(page.locator('main')).not.toContainText('Hana Hideable');

      // Archive keeps it, with a way back
      await page.goto('/admin/orders/archive');
      const section = page.locator('#hidden-orders');
      await expect(section.locator('summary')).toHaveText(
        /Hidden orders \(1\)/
      );
      await section.locator('summary').click();
      const row = section
        .locator('.hidden-row')
        .filter({ hasText: 'Hana Hideable' });
      await expect(row).toContainText('Shipping');
      await row.getByRole('button', { name: 'Show again' }).click();

      await expect(page).toHaveURL(/\/admin\/orders\/archive\?restored=1$/);
      await expect(
        page.getByRole('status').filter({ hasText: 'Order shown again' })
      ).toBeVisible();
      await expect(page.locator('#hidden-orders')).toHaveCount(0);

      await page.goto('/admin/orders/shipping');
      await expect(hana).toBeVisible();
      await page.goto('/admin');
      await expect(page.locator('main')).toContainText('Ship to Hana Hideable');
    });

    test('Hide on Pick Ups is offered too, and Undo brings the order back', async ({
      page,
    }) => {
      // Answered here: other specs need Pat listed while this runs
      for (const route of ['dismiss-order', 'undismiss-order']) {
        await page.route(`**/api/admin/${route}`, (r) =>
          r.fulfill({ json: { ok: true } })
        );
      }
      await page.goto('/admin/orders/pickups');
      const pat = page.locator('.order-row').filter({ hasText: 'Pat Pickup' });
      await openRow(pat);
      await pat.getByRole('button', { name: 'Hide from list' }).click();
      await expect(pat).toHaveCount(0);
      await page
        .locator('#admin-toast')
        .getByRole('button', { name: 'Undo' })
        .click();
      await expect(pat).toBeVisible();
    });

    test('Archive shows no Hidden orders section when nothing is hidden', async ({
      page,
    }) => {
      await page.goto('/admin/orders/archive');
      await expect(page.locator('#hidden-orders')).toHaveCount(0);
    });

    // These need Hana listed alongside Ada, and the Hide specs hide her, so they
    // run here, one at a time with those, with her shown again around each.
    test.describe('order lists with two shipments (plan 246)', () => {
      const adaRow = (page: Page) =>
        page.locator('.order-row').filter({ hasText: 'Ada Shipper' });

      test('search and sort survive an action, and the count and noun follow it', async ({
        page,
      }) => {
        await page.goto('/admin/orders/shipping');
        await expect(page.locator('#order-count')).toHaveText('2');
        await expect(page.locator('#order-noun')).toHaveText('shipments');
        // Read as a sentence: the pieces are inline, so a lost space would show
        await expect(page.getByText(/^2 pending shipments$/)).toBeVisible();

        await page.locator('#order-sort').click(); // newest first
        await page.locator('#order-search').fill('a'); // Ada and Hana both match
        await expect(page.locator('.order-row').first()).toContainText(
          'Hana Hideable'
        );

        await openRow(adaRow(page));
        await adaRow(page)
          .getByRole('button', { name: 'Mark shipped and email' })
          .click();
        await page.locator('#admin-confirm-ok').click();

        await expect(page.locator('#admin-toast')).toContainText(
          'Marked shipped: Ada Shipper'
        );
        await expect(adaRow(page)).toHaveCount(0);
        await expect(page.locator('#order-search')).toHaveValue('a');
        await expect(page.locator('#order-sort')).toContainText('Newest first');
        await expect(page.locator('#order-count')).toHaveText('1');
        await expect(page.locator('#order-noun')).toHaveText('shipment');
      });

      test('the open order is filled and the rest stay readable', async ({
        page,
      }) => {
        await page.goto('/admin/orders/shipping');
        const ada = adaRow(page);
        const hana = page
          .locator('.order-row')
          .filter({ hasText: 'Hana Hideable' });

        await openRow(ada);
        await page.mouse.move(0, 0);
        const fill = (row: Locator) =>
          row
            .locator('summary')
            .evaluate((el) => getComputedStyle(el).backgroundColor);
        expect(await fill(ada)).not.toBe(await fill(hana));
        await expect(hana).toHaveCSS('opacity', '1');
      });

      test('the page behind a confirm dialog does not scroll', async ({
        page,
      }) => {
        // Short enough to scroll, wide enough that no order covers the screen
        await page.setViewportSize({ width: 800, height: 500 });
        await page.goto('/admin/orders/shipping');
        const ada = adaRow(page);
        await openRow(ada);
        await ada
          .getByRole('button', { name: 'Mark shipped and email' })
          .click();
        await expect(page.locator('#admin-confirm')).toBeVisible();

        const before = await page.evaluate(() => window.scrollY);
        await page.mouse.move(5, 5);
        await page.mouse.wheel(0, 400);
        await expect(page.locator('html')).toHaveCSS('overflow', 'hidden');
        expect(await page.evaluate(() => window.scrollY)).toBe(before);

        await page.locator('#admin-confirm-cancel').click();
        await expect(page.locator('html')).not.toHaveCSS('overflow', 'hidden');
      });

      test('items rung up by hand are listed, not dropped', async ({
        page,
      }) => {
        await page.goto('/admin/orders/shipping');
        const hana = page
          .locator('.order-row')
          .filter({ hasText: 'Hana Hideable' });
        await expect(hana).toContainText('Test Stickers');
        await expect(hana).toContainText('Deck regrip');
        await expect(hana).toContainText('Custom item');
      });
    });

    test.describe('order actions without JavaScript (plan 246)', () => {
      // No script, so Hide is a plain form post that redirects to a banner.
      // Nested in the Hide describe: both act on Hana, so they must not overlap,
      // and its setup shows her again around each test.
      test.use({ javaScriptEnabled: false });

      test('Hide still posts and redirects to a banner that says how to undo it', async ({
        page,
      }) => {
        await page.goto('/admin/orders/shipping');
        const hana = page
          .locator('.order-row')
          .filter({ hasText: 'Hana Hideable' });
        await openRow(hana);
        await hana.getByRole('button', { name: 'Hide from list' }).click();

        await expect(page).toHaveURL(/\/admin\/orders\/shipping\?dismissed=1$/);
        await expect(
          page.getByRole('status').filter({ hasText: 'Order hidden' })
        ).toContainText('Done → Hidden orders');
        await expect(hana).toHaveCount(0);
      });
    });
  });

  test.describe('who did what (plans 253-255)', () => {
    test('a named sign-in is recorded, and the log and the page say who changed the banner', async ({
      page,
      baseURL,
    }) => {
      await loginAsAdmin(page, baseURL!, '/admin', ADMIN_TEST_TYLER_PASSWORD);
      // Saving the banner switched off and empty is the shop's default, so this
      // records an action without changing what the site shows.
      const save = await page.request.post('/api/admin/banner', {
        form: { text: '', expiresAt: '', linkUrl: '' },
        headers: { Origin: new URL(baseURL!).origin },
        maxRedirects: 0,
      });
      expect(save.status()).toBe(302);

      await page.goto('/admin/storefront/banner');
      await expect(page.locator('[data-last-changed]')).toContainText(
        /Last changed .* by Tyler\./
      );

      await page.goto('/admin/activity');
      const row = page
        .locator('.activity-row')
        .filter({ hasText: 'Saved the announcement banner (off)' })
        .first();
      await expect(row).toContainText('Tyler');
      await expect(
        page.locator('.activity-row').filter({ hasText: 'Signed in' }).first()
      ).toContainText('Tyler');
    });

    test('the shared password still works, and is recorded as Admin', async ({
      page,
    }) => {
      // beforeEach signed in with the shared password
      await page.request.post('/api/admin/banner', {
        form: { text: '', expiresAt: '', linkUrl: '' },
        headers: { Origin: 'http://localhost:4322' },
        maxRedirects: 0,
      });
      await page.goto('/admin/activity');
      await expect(
        page
          .locator('.activity-row')
          .filter({ hasText: 'Saved the announcement banner (off)' })
          .first()
      ).toContainText('Admin');
    });

    test('eight wrong passwords block that client for everyone, and Retry-After says how long', async ({
      page,
      baseURL,
    }) => {
      const ip = uniqueClientIp();
      const attempt = () =>
        page.request.post('/api/admin-auth', {
          form: { password: 'not-a-password', from: '/admin' },
          headers: {
            Origin: new URL(baseURL!).origin,
            'x-nf-client-connection-ip': ip,
          },
          maxRedirects: 0,
        });
      for (let i = 0; i < 8; i++) expect((await attempt()).status()).toBe(302);
      const blocked = await attempt();
      expect(blocked.status()).toBe(429);
      expect(Number(blocked.headers()['retry-after'])).toBeGreaterThan(0);

      // The right password does not get past a block...
      const right = await page.request.post('/api/admin-auth', {
        form: { password: 'e2e-admin-password', from: '/admin' },
        headers: {
          Origin: new URL(baseURL!).origin,
          'x-nf-client-connection-ip': ip,
        },
        maxRedirects: 0,
      });
      expect(right.status()).toBe(429);
      // ...but someone else on another address is unaffected
      await loginAsAdmin(page, baseURL!);
    });
  });

  test('shipping no longer carries the old order-id form', async ({ page }) => {
    await page.goto('/admin/orders/shipping');
    await expect(
      page.getByText('Correct tracking on a shipped order')
    ).toHaveCount(0);
    // Exact: the copy buttons are labelled "Copy order ID …"
    await expect(page.getByLabel('Order ID', { exact: true })).toHaveCount(0);
  });
});
