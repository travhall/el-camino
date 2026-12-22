import { test, expect, type Cookie, type Page } from '@playwright/test';
import sharp from 'sharp';
import { loginAsAdmin } from './helpers/admin';

/**
 * Writing and publishing posts on a phone (plan 259), against the stub server.
 *
 * The legal pages cannot be made in the admin, so the spec imports them from
 * the stubbed WordPress. It switches where the whole site reads news from, so it
 * runs one test at a time and puts the setting back. What it writes stays in the
 * local Blobs store between runs: posts it makes are moved to the Trash, and
 * the four imported legal pages (which the admin cannot delete) remain.
 */
test.describe.configure({ mode: 'serial' });
test.use({ viewport: { width: 390, height: 844 } });

const LIST = '/admin/content/posts';
const RUN = `${Date.now()}`;
const TITLE = `E2E post ${RUN}`;
const BODY = 'Written on a phone.';

let cookies: Cookie[];
let sourceBefore: 'admin' | 'wordpress';
let postPath = '';
const made = new Set<string>(['wp-990001']);

async function setSource(page: Page, baseURL: string, source: string) {
  const response = await page.request.post('/api/admin/news-source', {
    form: { source },
    headers: { Origin: new URL(baseURL).origin },
    maxRedirects: 0,
  });
  expect(response.headers()['location']).toContain('saved=1');
}

/** The editor, once its script is wired. */
async function openEditor(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState('load');
  await expect(page.getByRole('textbox', { name: 'Post text' })).toBeVisible();
}

async function newPost(page: Page): Promise<string> {
  await page.goto(LIST);
  await page.waitForLoadState('load');
  await page.getByRole('button', { name: 'New post' }).click();
  await expect(page).toHaveURL(/\/admin\/content\/posts\/[\w-]{36}$/);
  await page.waitForLoadState('load');
  const path = new URL(page.url()).pathname;
  made.add(path.split('/').pop()!);
  return path;
}

const body = (page: Page) => page.getByRole('textbox', { name: 'Post text' });
const titleBox = (page: Page) => page.getByRole('textbox', { name: 'Title' });
const saveState = (page: Page) => page.locator('[data-save-state]');

/** Do something that types, and wait until the server has it. */
async function saved(page: Page, typing: () => Promise<unknown>) {
  const response = page.waitForResponse('**/api/admin/post-save');
  await typing();
  await response;
  await expect(saveState(page)).toHaveText('Saved ✓');
}

async function publish(page: Page) {
  await page.locator('[data-publish]').click();
  await page.locator('#admin-confirm-ok').click();
  await expect(page).toHaveURL(/\?published=1$/);
  await page.waitForLoadState('load');
}

test.beforeAll(async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  const page = await context.newPage();
  await loginAsAdmin(page, baseURL!);
  cookies = await context.cookies();
  await page.goto('/admin/content/news-setup');
  sourceBefore =
    (await page.locator('#news-source').textContent()) === 'WordPress'
      ? 'wordpress'
      : 'admin';
  await context.close();
});

test.beforeEach(async ({ context }) => {
  await context.addCookies(cookies);
});

test.afterAll(async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  await context.addCookies(cookies);
  const page = await context.newPage();
  await setSource(page, baseURL!, sourceBefore);
  for (const id of made) {
    await page.goto(`${LIST}/${id}`);
    const trash = page.locator('form[action="/api/admin/post-trash"]');
    if (!(await trash.count())) continue;
    await page.request.post('/api/admin/post-trash', {
      form: {
        id,
        etag: await trash.locator('[name="etag"]').inputValue(),
      },
      headers: { Origin: new URL(baseURL!).origin },
      maxRedirects: 0,
    });
  }
  await context.close();
});

test('imports from the stubbed WordPress', async ({ page }) => {
  await page.goto('/admin/content/news-setup');
  await page.getByRole('button', { name: 'Import from WordPress' }).click();
  await expect(page).toHaveURL(/saved=1$/);

  await page.goto(LIST);
  const pages = page.getByRole('region', { name: 'Pages' });
  for (const name of [
    'Privacy Policy',
    'Return Policy',
    'Shipping Policy',
    'Terms and Conditions',
  ]) {
    await expect(pages.getByRole('link', { name }).first()).toBeVisible();
  }
});

test('writes a post on a phone, publishes it and reads it', async ({
  page,
  baseURL,
}) => {
  await setSource(page, baseURL!, 'wordpress');
  postPath = await newPost(page);
  await expect(page.getByText('Publishing is not live yet.')).toBeVisible();

  await saved(page, async () => {
    await titleBox(page).fill(TITLE);
    await body(page).click();
    await page.keyboard.type(BODY);
  });

  await page.reload();
  await page.waitForLoadState('load');
  await expect(titleBox(page)).toHaveValue(TITLE);
  await expect(body(page)).toContainText(BODY);
  await expect(page.locator('[data-recovered]')).toBeHidden();

  // The bar stays at the bottom of the screen, with every button on it and
  // big enough for a thumb, on the narrowest phones too.
  const videoMenu = page.locator('[data-video-menu]');
  await expect(videoMenu).toBeHidden();
  for (const width of [360, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page.getByRole('button', { name: 'Add video' }).click();
    await expect(videoMenu).toBeVisible();
    const bar = (await page.locator('[data-toolbar]').boundingBox())!;
    expect(bar.y + bar.height).toBeCloseTo(844, 0);
    const buttons = await page.locator('[data-toolbar] button').all();
    expect(buttons).toHaveLength(12);
    for (const button of buttons) {
      const name = `${await button.getAttribute('aria-label')} at ${width}px`;
      const box = (await button.boundingBox())!;
      expect(box.width, name).toBeGreaterThanOrEqual(44);
      expect(box.height, name).toBeGreaterThanOrEqual(44);
      await expect(button, name).toBeInViewport({ ratio: 1 });
    }
    await page.getByRole('button', { name: 'Add video' }).click();
    await expect(videoMenu).toBeHidden();
  }
  await expect(page.getByRole('button', { name: 'Bold' })).toHaveAttribute(
    'aria-pressed',
    'false'
  );

  await page.locator('[data-publish]').click();
  await expect(page.locator('#admin-confirm')).toContainText(
    'Publish this post?'
  );
  await expect(page.locator('#admin-confirm')).toContainText('No cover photo');
  await page.locator('#admin-confirm-ok').click();
  await expect(page).toHaveURL(/\?published=1$/);
  // While visitors read WordPress there is no post to view or send.
  const panel = page.locator('[data-published]');
  await expect(panel).toContainText('Saved as published');
  await expect(panel).toContainText('after the switch');
  await expect(panel.getByRole('link', { name: 'Preview' })).toBeVisible();
  await expect(panel.getByRole('link', { name: 'View post' })).toHaveCount(0);
  await expect(panel.locator('button')).toHaveCount(0);
  await expect(panel).not.toContainText('catch up');

  await setSource(page, baseURL!, 'admin');
  await page.reload();
  await page.waitForLoadState('load');
  await expect(panel.getByText('Published ✓', { exact: true })).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Copy link' })).toBeVisible();
  await expect(panel).toContainText('catch up');
  await panel.getByRole('link', { name: 'View post' }).click();
  await expect(page).toHaveURL(/\/news\/e2e-post-\d+$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(TITLE);
  await expect(page.getByText(BODY)).toBeVisible();
});

test('pastes a video link into an embed, and publishes a player', async ({
  page,
  context,
  baseURL,
}) => {
  const link = 'https://youtu.be/dQw4w9WgXcQ?si=x';
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  // Nothing here needs YouTube itself.
  await page.route(/youtube(-nocookie)?\.com|ytimg\.com/, (route) =>
    route.abort()
  );
  await setSource(page, baseURL!, 'admin');
  await newPost(page);
  const paste = async (text: string) => {
    await page.evaluate((copy) => navigator.clipboard.writeText(copy), text);
    await page.keyboard.press('ControlOrMeta+V');
  };
  const cards = page.locator('[data-embed]');

  await titleBox(page).fill(`${TITLE} video`);
  await body(page).click();
  await paste(` ${link}\n`);
  await expect(cards).toHaveCount(1);
  await expect(cards).toContainText('YouTube');
  await expect(cards.locator('img')).toHaveAttribute(
    'src',
    'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg'
  );
  await expect(body(page).locator('iframe')).toHaveCount(0);

  const remove = cards.getByRole('button', { name: 'Remove YouTube video' });
  const size = (await remove.boundingBox())!;
  expect(size.width).toBeGreaterThanOrEqual(44);
  expect(size.height).toBeGreaterThanOrEqual(44);
  await remove.click();
  await expect(cards).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+Z');
  await expect(cards).toHaveCount(1);

  // The same link over selected words is a link.
  await body(page).locator('p').last().click();
  await page.keyboard.type('Watch this');
  // Not Shift+Home, which selects nothing on a Mac.
  for (let i = 0; i < 'Watch this'.length; i++) {
    await page.keyboard.press('Shift+ArrowLeft');
  }
  await saved(page, () => paste(link));
  await expect(cards).toHaveCount(1);
  await expect(
    body(page).getByRole('link', { name: 'Watch this' })
  ).toHaveAttribute('href', link);

  await publish(page);
  await page
    .locator('[data-published]')
    .getByRole('link', { name: 'View post' })
    .click();
  await expect(page.locator('.post-body iframe')).toHaveAttribute(
    'src',
    'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ'
  );
  await expect(page.getByRole('link', { name: 'Watch this' })).toHaveAttribute(
    'href',
    link
  );
});

/** A small picture, the same bytes every run so the local store does not grow. */
const picture = (width: number, height: number, background: string) =>
  sharp({ create: { width, height, channels: 3, background } });

const png = async (name: string, colour: string) => ({
  name,
  mimeType: 'image/png',
  buffer: await picture(40, 30, colour).png().toBuffer(),
});

/** As a phone stores an upright shot: on its side, saying so, and where. */
const sideways = async () => ({
  name: 'phone.jpg',
  mimeType: 'image/jpeg',
  buffer: await picture(60, 40, '#2a7')
    .withExif({
      IFD0: { Make: 'TestPhone' },
      IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '30/1 16/1 0/1' },
    })
    .withMetadata({ orientation: 6 })
    .jpeg()
    .toBuffer(),
});

async function pick(
  page: Page,
  opener: string,
  files: Awaited<ReturnType<typeof png>>[]
) {
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: opener }).click();
  await (await chooser).setFiles(files);
}

test('adds photos from the phone and publishes them', async ({
  page,
  baseURL,
}) => {
  await setSource(page, baseURL!, 'admin');
  await newPost(page);
  await titleBox(page).fill(`${TITLE} photos`);
  await body(page).click();
  await page.keyboard.type('New in.');

  const photos = page.locator('[data-editor] [data-photo]');
  await pick(page, 'Add photo', [
    await png('red.png', '#c00'),
    await sideways(),
  ]);
  await expect(photos.locator('img')).toHaveCount(2);
  // In the order picked, and the second stood up the right way.
  await expect(photos.nth(0).locator('img')).toHaveAttribute('width', '40');
  await expect(photos.nth(1).locator('img')).toHaveAttribute('width', '40');
  await expect(photos.nth(1).locator('img')).toHaveAttribute('height', '60');
  const stored = await photos.nth(1).locator('img').getAttribute('src');
  const kept = await (await page.request.get(stored!)).body();
  const about = await sharp(kept).metadata();
  expect([about.width, about.height, about.orientation ?? 1]).toEqual([
    40, 60, 1,
  ]);
  expect(kept.includes('TestPhone')).toBe(false);
  expect(about.exif?.includes('TestPhone') ?? false).toBe(false);

  await saved(page, async () => {
    await photos.nth(0).getByLabel('Alt text').fill('A red square');
    await photos.nth(0).getByLabel('Caption').pressSequentially('Just in');
  });
  await expect(photos.nth(0).getByLabel('Caption')).toBeFocused();

  await page.getByText('Post settings').click();
  await saved(page, () =>
    png('cover.png', '#00c').then((file) =>
      pick(page, 'Add a cover photo', [file])
    )
  );
  await expect(page.locator('[data-cover-image]')).toBeVisible();

  for (const width of [360, 390]) {
    await page.setViewportSize({ width, height: 844 });
    for (const button of await page
      .locator(
        '[data-editor] [data-photo] button, [data-cover] button, ' +
          '[data-cover] a'
      )
      .all()) {
      if (!(await button.isVisible())) continue;
      const box = (await button.boundingBox())!;
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
    }
  }

  await publish(page);
  await page
    .locator('[data-published]')
    .getByRole('link', { name: 'View post' })
    .click();
  const shown = page.locator('.post-body figure img');
  await expect(shown).toHaveCount(2);
  await expect(shown.first()).toHaveAttribute('alt', 'A red square');
  await expect(page.locator('.post-body figcaption')).toHaveText('Just in');
  // The picture itself arrives, through the image CDN.
  await shown.first().scrollIntoViewIfNeeded();
  await expect
    .poll(() =>
      shown.first().evaluate((img: HTMLImageElement) => img.naturalWidth)
    )
    .toBeGreaterThan(0);
});

test('keeps a photo to try again after signing in', async ({
  page,
  context,
  baseURL,
}) => {
  await setSource(page, baseURL!, 'admin');
  await newPost(page);
  await saved(page, () => titleBox(page).fill(`${TITLE} signed out photo`));
  await context.clearCookies();

  const photo = page.locator('[data-editor] [data-photo]');
  await pick(page, 'Add photo', [await png('green.png', '#0a0')]);
  await expect(photo).toContainText('You are signed out.');
  await page.locator('[data-publish]').click();
  await expect(page.locator('[data-notice]')).toContainText(
    'Not published. A photo did not upload.'
  );
  // Nor can it be left behind by going elsewhere.
  await page.getByRole('link', { name: 'Posts', exact: true }).first().click();
  await expect(page).toHaveURL(/\/admin\/content\/posts\/[\w-]{36}$/);

  await context.addCookies(cookies);
  await saved(page, () =>
    photo.getByRole('button', { name: 'Try again' }).click()
  );
  await expect(photo.locator('img')).toBeVisible();
});

test('keeps changes to a published post off the site until published', async ({
  page,
}) => {
  await openEditor(page, postPath);
  await saved(page, () => titleBox(page).fill(`${TITLE} edited`));

  await page.goto(LIST);
  await expect(
    page.getByRole('link', { name: `${TITLE} edited` })
  ).toContainText('Published · unpublished changes');

  await openEditor(page, postPath);
  await page.getByRole('link', { name: 'Preview' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    `${TITLE} edited`
  );
  await expect(page.getByText(BODY)).toBeVisible();
  await page.getByRole('link', { name: 'Back to editing' }).click();
  await page.waitForLoadState('load');

  await page.getByRole('button', { name: 'Discard changes' }).click();
  await page.locator('#admin-confirm-ok').click();
  await expect(page).toHaveURL(/\?discarded=1$/);
  await page.waitForLoadState('load');
  await expect(titleBox(page)).toHaveValue(TITLE);

  // Published changes leave a version behind, which can be put back.
  await saved(page, () => titleBox(page).fill(`${TITLE} second`));
  await expect(page.locator('[data-publish]')).toHaveText('Publish changes');
  await publish(page);
  await page.getByText('Versions', { exact: true }).click();
  await page
    .getByRole('button', { name: /^Restore version/ })
    .first()
    .click();
  await page.locator('#admin-confirm-ok').click();
  await expect(page).toHaveURL(/\?restored=1$/);
  await expect(titleBox(page)).toHaveValue(TITLE);
});

test('keeps what is typed without a connection, and will not publish an older draft', async ({
  page,
  context,
}) => {
  await openEditor(page, postPath);
  await context.setOffline(true);

  await titleBox(page).fill(`${TITLE} offline`);
  await expect(saveState(page)).toHaveText(
    'No connection. Kept on this phone.'
  );
  await page.locator('[data-publish]').click();
  await expect(page.locator('[data-notice]')).toContainText('Not published.');
  await expect(page.locator('#admin-confirm')).toBeHidden();

  await saved(page, () => context.setOffline(false));
});

test('carries on after signing in again', async ({ page, context }) => {
  await openEditor(page, postPath);
  await context.clearCookies();

  await titleBox(page).fill(`${TITLE} signed out`);
  await expect(saveState(page)).toContainText('Signed out.');
  await expect(page.getByRole('link', { name: 'Sign in' })).toHaveAttribute(
    'target',
    '_blank'
  );

  await context.addCookies(cookies);
  await saved(page, () =>
    page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  );
});

test('offers a choice when the post changed on another device', async ({
  page,
  context,
}) => {
  await openEditor(page, postPath);
  const other = await context.newPage();
  await openEditor(other, postPath);
  await saved(other, () => titleBox(other).fill(`${TITLE} from the laptop`));
  await other.close();

  await titleBox(page).fill(`${TITLE} from the phone`);
  await expect(page.locator('[data-conflict]')).toBeVisible();
  await page.getByRole('button', { name: 'Keep mine as a copy' }).click();

  await expect(page).not.toHaveURL(new RegExp(`${postPath}$`));
  await page.waitForLoadState('load');
  made.add(new URL(page.url()).pathname.split('/').pop()!);
  await expect(titleBox(page)).toHaveValue(`${TITLE} from the phone`);

  // The phone's text is still on the phone for the first post.
  await openEditor(page, postPath);
  await expect(titleBox(page)).toHaveValue(`${TITLE} from the laptop`);
  await page.getByRole('button', { name: 'Restore unsaved text' }).click();
  await expect(titleBox(page)).toHaveValue(`${TITLE} from the phone`);
  await expect(saveState(page)).toHaveText('Saved ✓');
});

test('takes a post off the site, to the Trash and back', async ({ page }) => {
  await openEditor(page, postPath);
  await page.getByRole('button', { name: 'Unpublish' }).click();
  await page.locator('#admin-confirm-ok').click();
  await expect(page).toHaveURL(/\?unpublished=1$/);
  await page.waitForLoadState('load');

  await page.getByRole('button', { name: 'Delete' }).click();
  await page.locator('#admin-confirm-ok').click();
  await expect(page).toHaveURL(/\?trashed=1$/);
  await page.waitForLoadState('load');

  const trash = page.getByRole('region', { name: 'Trash' });
  await trash.getByText(/^Trash \(\d+\)$/).click();
  await trash
    .getByRole('button', { name: `Restore ${TITLE} from the phone` })
    .click();
  await expect(page).toHaveURL(/\?restored=1$/);
  await expect(page.locator(`a[href="${postPath}"]`)).toContainText('Draft');
});

test('a legal page has no settings and cannot be taken down', async ({
  page,
}) => {
  await page.goto(LIST);
  await page
    .getByRole('region', { name: 'Pages' })
    .getByRole('link', { name: 'Return Policy' })
    .first()
    .click();
  await page.waitForLoadState('load');

  await expect(body(page)).toContainText('from the stubbed WordPress');
  await expect(page.getByText('Post settings')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Unpublish' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Delete' })).toHaveCount(0);
});
