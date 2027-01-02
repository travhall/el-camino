import {
  test,
  expect,
  type Cookie,
  type Locator,
  type Page,
  type Route,
} from '@playwright/test';
import sharp from 'sharp';
import { DECK, TEE } from './fixtures/square-catalog.mjs';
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
const POLICIES = '/admin/storefront/policies';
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
  expect(response.headers()['location']).toContain('saved=switch');
}

/** The editor, once its script is wired. */
async function openEditor(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState('load');
  await expect(page.getByRole('textbox', { name: 'Post text' })).toBeVisible();
}

/** An insert button. On a phone it is under the bar's "Add". */
async function insert(page: Page, name: string) {
  const button = page.getByRole('button', { name, exact: true });
  const more = page.locator('[data-command="more"]');
  if (!(await button.isVisible()) && (await more.isVisible())) {
    await more.click();
  }
  await button.click();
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

/** "View post" opens a tab of its own; most tests read the post in this one. */
async function viewPost(page: Page) {
  const link = page
    .locator('[data-published]')
    .getByRole('link', { name: 'View post' });
  await page.goto((await link.getAttribute('href'))!);
}

/** Clicks a link that opens a new tab, and returns that tab. */
async function inNewTab(page: Page, link: Locator): Promise<Page> {
  const [tab] = await Promise.all([page.waitForEvent('popup'), link.click()]);
  // It opens blank and is sent to its address after the save.
  await tab.waitForURL((url) => url.protocol !== 'about:');
  await tab.waitForLoadState('load');
  return tab;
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
  // The stub's Cloudinary account is made up: nothing may go to the real one.
  await context.route(/cloudinary\.com/, (route) => route.abort());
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
  await expect(page).toHaveURL(/saved=import$/);

  await page.goto(POLICIES);
  for (const name of [
    'Privacy Policy',
    'Return Policy',
    'Shipping Policy',
    'Terms and Conditions',
  ]) {
    await expect(
      page.getByRole('link', { name: `Edit ${name}` }).first()
    ).toBeVisible();
  }
});

test('writes a post on a phone, publishes it and reads it', async ({
  page,
  baseURL,
}) => {
  await setSource(page, baseURL!, 'wordpress');
  postPath = await newPost(page);
  await expect(
    page.getByText('Publishing is not live yet.').filter({ visible: true })
  ).toBeVisible();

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
  // The editor's own bar is the only one at the bottom.
  await expect(
    page.getByRole('navigation', { name: 'Admin sections' })
  ).toHaveCount(0);
  const toolbar = page.locator('[data-toolbar]');
  const more = page.locator('[data-command="more"]');
  const thumbs = async (width: number, count: number) => {
    const buttons = await toolbar.locator('button:visible').all();
    expect(buttons).toHaveLength(count);
    for (const button of buttons) {
      const name = `${await button.getAttribute('data-command')} at ${width}px`;
      const box = (await button.boundingBox())!;
      expect(box.width, name).toBeGreaterThanOrEqual(44);
      expect(box.height, name).toBeGreaterThanOrEqual(44);
      await expect(button, name).toBeInViewport({ ratio: 1 });
    }
  };
  for (const width of [360, 390]) {
    await page.setViewportSize({ width, height: 844 });
    // One row at rest: the five most used, and "Add".
    const resting = (await toolbar.boundingBox())!;
    expect(resting.y + resting.height).toBeCloseTo(844, 0);
    expect(resting.height, `bar at ${width}px`).toBeLessThanOrEqual(64);
    await thumbs(width, 6);

    // "Add" opens the rest above it; nothing is lost on a phone.
    await more.click();
    await thumbs(width, 14);
    await page.getByRole('button', { name: 'Add video' }).click();
    await expect(videoMenu).toBeVisible();
    await page.getByRole('button', { name: 'Add video' }).click();
    await expect(videoMenu).toBeHidden();
    await more.click();
    await expect(toolbar.locator('button:visible')).toHaveCount(6);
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
  await expect(
    panel.getByRole('button', { name: /Share|Copy link/ })
  ).toHaveCount(0);
  await expect(panel).not.toContainText('catch up');

  await setSource(page, baseURL!, 'admin');
  await page.reload();
  await page.waitForLoadState('load');
  await expect(panel.getByText('Published ✓', { exact: true })).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Copy link' })).toBeVisible();
  await expect(panel).toContainText('catch up');
  const view = await inNewTab(
    page,
    panel.getByRole('link', { name: 'View post' })
  );
  await expect(view).toHaveURL(/\/news\/e2e-post-\d+$/);
  await expect(view.getByRole('heading', { level: 1 })).toHaveText(TITLE);
  await expect(view.getByText(BODY)).toBeVisible();
  // The editor is still where it was.
  await expect(page).toHaveURL(/\?published=1$/);
  // No cover: the title has the row to itself.
  await expect(view.locator('article header img')).toHaveCount(0);
  await view.close();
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
  await viewPost(page);
  // The player loads only when it is asked for.
  await expect(page.locator('.post-body iframe')).toHaveCount(0);
  const play = page.getByRole('button', { name: 'Play YouTube video' });
  // The whole picture is the button.
  expect((await play.boundingBox())!.height).toBeGreaterThan(150);
  await play.click();
  await expect(page.locator('.post-body iframe')).toHaveAttribute(
    'src',
    'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1'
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
  await insert(page, opener);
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
    await photos.nth(0).getByLabel('Describe the photo').fill('A red square');
    await photos.nth(0).getByLabel('Caption').pressSequentially('Just in');
  });
  await expect(photos.nth(0).getByLabel('Caption')).toBeFocused();

  // In sight without opening anything.
  await saved(page, () =>
    png('cover.png', '#00c').then((file) =>
      pick(page, 'Add a cover photo', [file])
    )
  );
  await expect(page.locator('[data-cover-image]')).toBeVisible();

  // Under 16px an iPhone zooms in on a field.
  const fields = page.locator(
    '[data-post-editor] :is(select, textarea, ' +
      'input:not([type="checkbox"]):not([type="file"]))'
  );
  for (const field of await fields.all()) {
    if (!(await field.isVisible())) continue;
    expect(
      await field.evaluate((el) => parseFloat(getComputedStyle(el).fontSize)),
      await field.evaluate((el) => el.outerHTML.slice(0, 80))
    ).toBeGreaterThanOrEqual(16);
  }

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
  await viewPost(page);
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

const CLOUDINARY = 'https://api.cloudinary.com/v1_1/e2e-cloud/video/upload';
const CLIP = {
  name: 'clip.mov',
  mimeType: 'video/quicktime',
  buffer: Buffer.from('stands in for a clip'),
};

/**
 * Our signing route and Cloudinary, both faked. Each upload waits in `uploads`
 * until the test answers it.
 */
async function fakeCloudinary(page: Page) {
  const seen = { signed: 0, uploads: [] as Route[] };
  await page.route('**/api/admin/video-signature', (route) => {
    seen.signed++;
    return route.fulfill({
      json: {
        uploadUrl: CLOUDINARY,
        fields: { api_key: 'e2e-key', timestamp: '1', signature: 'faked' },
      },
    });
  });
  await page.route(CLOUDINARY, (route) => {
    seen.uploads.push(route);
  });
  return seen;
}

/** What visitors fetch from Cloudinary, faked too. Lists what was asked for. */
async function fakeDelivery(page: Page) {
  const fetched: string[] = [];
  const poster = await sharp({
    create: { width: 72, height: 128, channels: 3, background: '#335577' },
  })
    .jpeg()
    .toBuffer();
  await page.route('https://res.cloudinary.com/**', (route) => {
    const url = route.request().url();
    fetched.push(url);
    return url.endsWith('.jpg')
      ? route.fulfill({ contentType: 'image/jpeg', body: poster })
      : route.fulfill({ contentType: 'video/mp4', body: 'not a real clip' });
  });
  return fetched;
}

// Landscape numbers for an upright clip (its poster is 72 by 128), as an
// iPhone's rotation flag can leave them.
const arrive = (upload: Route) =>
  upload.fulfill({
    headers: { 'access-control-allow-origin': '*' },
    json: { public_id: 'posts/e2e-clip', width: 1280, height: 720 },
  });

const clipCard = (page: Page) => page.locator('[data-editor] [data-video]');

async function pickClip(page: Page) {
  await insert(page, 'Add video');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Upload a clip' }).click();
  await (await chooser).setFiles(CLIP);
}

test('uploads a clip from the phone and publishes it', async ({
  page,
  baseURL,
}) => {
  await setSource(page, baseURL!, 'admin');
  const cloud = await fakeCloudinary(page);
  await newPost(page);
  const path = new URL(page.url()).pathname;
  await saved(page, () => titleBox(page).fill(`${TITLE} clip`));

  // Above "Paste a link", and both big enough for a thumb.
  await insert(page, 'Add video');
  const upload = page.getByRole('button', { name: 'Upload a clip' });
  const link = page.getByRole('button', { name: 'Paste a link' });
  await thumbSized(upload, 'Upload a clip');
  await thumbSized(link, 'Paste a link');
  await shot(page, 'clip-menu');
  expect((await upload.boundingBox())!.y).toBeLessThan(
    (await link.boundingBox())!.y
  );
  await insert(page, 'Add video');

  await pickClip(page);
  const card = clipCard(page);
  await expect(card).toContainText('Uploading video');
  await expect(card.getByRole('progressbar')).toBeVisible();
  const remove = card.getByRole('button', { name: 'Remove video' });
  await remove.scrollIntoViewIfNeeded();
  await thumbSized(remove, 'Remove video');
  await shot(page, 'clip-uploading');

  await page.locator('[data-publish]').click();
  await expect(page.locator('[data-notice]')).toHaveText(
    'Not published. Wait for the video to finish uploading.'
  );
  await expect(page.locator('#admin-confirm')).toBeHidden();

  await expect.poll(() => cloud.uploads.length).toBe(1);
  await saved(page, () => arrive(cloud.uploads[0]));
  await expect(card).toContainText('Uploaded video');
  await expect(page.locator('[data-notice]')).toBeHidden();

  // Dismissing the file picker undoes nothing.
  await page.locator('[data-video-file]').dispatchEvent('cancel');
  await expect(card).toContainText('Uploaded video');

  const delivery = 'https://res.cloudinary.com/e2e-cloud/video/private';
  const poster = `${delivery}/so_0,c_limit,w_1280,h_1280,q_auto/posts/e2e-clip.jpg`;
  const clip = `${delivery}/c_limit,w_1280,h_1280/vc_h264,q_auto/posts/e2e-clip.mp4`;
  const fetched = await fakeDelivery(page);
  await publish(page);
  await expect(page.locator('[data-published]')).toContainText(
    'The video may take a few minutes before it plays.'
  );
  await viewPost(page);
  await expect(page).toHaveURL(/\/news\/e2e-post-\d+-clip$/);
  await page.waitForLoadState('load');

  const video = page.locator('.post-body video');
  await expect(video).toHaveAttribute('controls', '');
  await expect(video).toHaveAttribute('playsinline', '');
  await expect(video).toHaveAttribute('preload', 'none');
  await expect(video).toHaveAttribute('poster', poster);
  await expect(video.locator('source[type="video/mp4"]')).toHaveAttribute(
    'src',
    clip
  );
  // Upright, as the poster is, whatever the stored numbers say, and no taller
  // than 80% of the screen.
  await expect
    .poll(async () => {
      const { width, height } = (await video.boundingBox())!;
      return width / height;
    })
    .toBeCloseTo(720 / 1280, 2);
  expect((await video.boundingBox())!.height).toBeLessThanOrEqual(
    844 * 0.8 + 1
  );
  await video.scrollIntoViewIfNeeded();
  await shot(page, 'clip-published');

  // Nothing of the clip until it is asked for, and then the page's security
  // policy lets it through.
  expect(fetched).not.toContain(clip);
  await video.evaluate((player: HTMLVideoElement) => {
    player.preload = 'auto';
    player.load();
  });
  await expect.poll(() => fetched).toContain(clip);

  await openEditor(page, path);
  await expect(card).toContainText('Uploaded video');
});

test('keeps a failed clip to try again, with a fresh signature', async ({
  page,
  baseURL,
}) => {
  await setSource(page, baseURL!, 'admin');
  const cloud = await fakeCloudinary(page);
  await newPost(page);
  await saved(page, () => titleBox(page).fill(`${TITLE} lost clip`));

  await pickClip(page);
  await expect.poll(() => cloud.uploads.length).toBe(1);
  await cloud.uploads[0].abort('connectionreset');

  const card = clipCard(page);
  await expect(card).toContainText('No connection. That video did not upload.');
  await expect(card.getByRole('progressbar')).toHaveCount(0);
  // Nor can it be left behind by going elsewhere.
  await page.getByRole('link', { name: 'Posts', exact: true }).first().click();
  await expect(page).toHaveURL(/\/admin\/content\/posts\/[\w-]{36}$/);

  const again = card.getByRole('button', { name: 'Try again' });
  await again.scrollIntoViewIfNeeded();
  await thumbSized(again, 'Try again');
  await shot(page, 'clip-failed');
  await again.click();
  await expect.poll(() => cloud.uploads.length).toBe(2);
  expect(cloud.signed).toBe(2);
  await saved(page, () => arrive(cloud.uploads[1]));
  await expect(card).toContainText('Uploaded video');
});

test('says a clip was lost when the page was dropped mid-upload', async ({
  page,
  context: tab,
  baseURL,
}) => {
  await setSource(page, baseURL!, 'admin');
  const cloud = await fakeCloudinary(page);
  const path = await newPost(page);
  await saved(page, () => titleBox(page).fill(`${TITLE} dropped clip`));
  await pickClip(page);
  await expect.poll(() => cloud.uploads.length).toBe(1);

  // As iOS drops a tab: without asking.
  await page.close({ runBeforeUnload: false });
  const again = await tab.newPage();
  await openEditor(again, path);

  await expect(again.locator('[data-notice]')).toContainText(
    'A video had not finished uploading when this page was last closed.'
  );
  await expect(clipCard(again)).toHaveCount(0);
});

test('adds an event and publishes its card', async ({ page, baseURL }) => {
  await setSource(page, baseURL!, 'admin');
  await newPost(page);
  await titleBox(page).fill(`${TITLE} event`);

  const form = page.getByRole('dialog', { name: /event/i });
  const card = page.locator('[data-editor] [data-event]');
  const save = form.getByRole('button', { name: 'Save' });
  await insert(page, 'Add event');
  await expect(form.getByLabel('Location')).toHaveValue('El Camino Skate Shop');

  // On the narrowest phones: thumb-sized, no zoom, nothing off the side.
  for (const width of [360, 390]) {
    await page.setViewportSize({ width, height: 844 });
    for (const control of await form
      .locator('button, input:not([type="file"]), textarea')
      .all()) {
      if (!(await control.isVisible())) continue;
      const name = `${await control.evaluate((el) => el.outerHTML.slice(0, 60))} at ${width}px`;
      const box = (await control.boundingBox())!;
      // A checkbox is small; the label around it is what is tapped.
      const tapped =
        (await control.getAttribute('type')) === 'checkbox'
          ? (await control.locator('..').boundingBox())!
          : box;
      expect(tapped.height, name).toBeGreaterThanOrEqual(44);
      expect(box.x + box.width, name).toBeLessThanOrEqual(width);
    }
    for (const field of await form.locator('input, textarea').all()) {
      expect(await field.evaluate((el) => getComputedStyle(el).fontSize)).toBe(
        '16px'
      );
    }
  }

  // With the keyboard up, "Save" stays in reach and the rest can be scrolled to.
  await page.setViewportSize({ width: 390, height: 420 });
  await expect(save).toBeInViewport({ ratio: 1 });
  // Only the fields scroll, or "Save" could be scrolled away.
  expect(
    await form.evaluate((el) => el.scrollHeight - el.clientHeight)
  ).toBeLessThanOrEqual(0);
  const photo = form.getByRole('button', { name: 'Add a photo' });
  await expect(photo).not.toBeInViewport();
  await photo.scrollIntoViewIfNeeded();
  await expect(photo).toBeInViewport({ ratio: 1 });
  await expect(save).toBeInViewport({ ratio: 1 });
  await page.setViewportSize({ width: 390, height: 844 });

  await save.click();
  await expect(form.getByRole('alert')).toHaveText(
    'Add the name of the event.'
  );
  await form.getByLabel('Name').fill('Board art night');
  await form.getByLabel('Date').fill('2999-01-09');
  await form.getByLabel('Start time').fill('14:00');
  await form.getByLabel('End time').fill('18:00');
  await form.getByLabel('Description').fill('Paint a deck.');
  await form.getByLabel('Sign-up link').fill('example.com/signup');
  await form.getByLabel('Registration required').check();
  await pick(page, 'Add a photo', [await png('flyer.png', '#c60')]);
  await expect(form.locator('img')).toBeVisible();

  // Dismissing the photo picker says `cancel` too, which is not the form's.
  await form.locator('[data-event-photo-file]').dispatchEvent('cancel');
  await expect(page.locator('#admin-confirm')).toBeHidden();
  await expect(form.getByLabel('Name')).toHaveValue('Board art night');

  // Closing with words in it asks first; Escape is the same as "Cancel".
  await page.keyboard.press('Escape');
  await expect(page.locator('#admin-confirm')).toContainText(
    'Throw away this event?'
  );
  await page.locator('#admin-confirm-cancel').click();
  await expect(form.getByLabel('Name')).toHaveValue('Board art night');

  await saved(page, () => save.click());
  await expect(form).toBeHidden();
  await expect(card).toContainText('Board art night');
  await expect(card).toContainText(
    'Wednesday, January 9, 2999 · 2:00 PM – 6:00 PM'
  );
  await expect(card.locator('img')).toBeVisible();
  for (const button of await card.locator('button').all()) {
    expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
  await expect(page.getByLabel('Event', { exact: true })).toBeChecked();

  const change = async (location: string) => {
    await card.getByRole('button', { name: /^Change/ }).click();
    await expect(form.getByLabel('Name')).toHaveValue('Board art night');
    await form.getByLabel('Location').fill(location);
    await saved(page, () => save.click());
    await expect(card).toContainText(location);
  };
  const published = async () => {
    await publish(page);
    await viewPost(page);
    // One event: when and where are in the header.
    await expect(page.locator('.event-facts')).toContainText(
      'Wednesday, January 9, 2999'
    );
    return JSON.parse(
      (await page
        .locator('.event-facts script[type="application/ld+json"]')
        .textContent())!
    );
  };

  await change('Boyd Park');
  const path = new URL(page.url()).pathname;
  expect((await published()).location).toEqual({
    '@type': 'Place',
    name: 'Boyd Park',
  });

  await openEditor(page, path);
  await change('El Camino Skate Shop');
  const data = await published();
  expect(data['@type']).toBe('Event');
  expect(data.startDate).toBe('2999-01-09T14:00');
  expect(data.location.address.streetAddress).toBe('310 Water Street');

  const event = page.locator('.event-facts');
  await expect(event).toContainText('Registration required');
  // Its words and photo are in the text.
  await expect(page.locator('.post-bands')).toContainText('Paint a deck.');
  await expect(
    page.locator('.post-bands img[alt="Board art night"]')
  ).toBeVisible();
  const signUp = event.getByRole('link', { name: 'Sign up' });
  await expect(signUp).toHaveAttribute('href', 'https://example.com/signup');
  expect((await signUp.boundingBox())!.height).toBeGreaterThanOrEqual(44);
});

test('keeps changes to a published post off the site until published', async ({
  page,
}) => {
  await openEditor(page, postPath);
  await saved(page, () => titleBox(page).fill(`${TITLE} edited`));

  await page.goto(LIST);
  await expect(
    page.getByRole('link', { name: `${TITLE} edited` })
  ).toContainText('Changes not live');

  await openEditor(page, postPath);
  const preview = await inNewTab(
    page,
    page.getByRole('link', { name: 'Preview' })
  );
  await expect(preview.getByRole('heading', { level: 1 })).toHaveText(
    `${TITLE} edited`
  );
  await expect(preview.getByText(BODY)).toBeVisible();
  // Going back closes the preview's tab; the editor never left.
  await Promise.all([
    preview.waitForEvent('close'),
    preview.getByRole('link', { name: 'Back to editing' }).click(),
  ]);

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
  // It says how old it is, and that the draft here would be replaced.
  await expect(page.locator('[data-recovered-text]')).toContainText(
    /from [A-Z][a-z]{2} \d{1,2}, .*The draft here was saved separately/
  );
  await page.getByRole('button', { name: 'Restore unsaved text' }).click();
  await expect(page.locator('#admin-confirm')).toContainText(
    'Replace the draft in the editor'
  );
  await page.locator('#admin-confirm-ok').click();
  await expect(titleBox(page)).toHaveValue(`${TITLE} from the phone`);
  await expect(saveState(page)).toHaveText('Saved ✓');
});

test('takes a post off the site, to the Trash and back', async ({ page }) => {
  await openEditor(page, postPath);
  await page.getByRole('button', { name: 'Unpublish' }).click();
  await page.locator('#admin-confirm-ok').click();
  await expect(page).toHaveURL(/\?unpublished=1$/);
  await page.waitForLoadState('load');

  await page.getByRole('button', { name: 'Move to Trash' }).click();
  await page.locator('#admin-confirm-ok').click();
  await expect(page).toHaveURL(/\?trashed=1&id=[\w-]+$/);
  await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();
  await page.waitForLoadState('load');

  const trash = page.getByRole('region', { name: 'Trash' });
  await trash.getByText(/^Trash \(\d+\)$/).click();
  await trash
    .getByRole('button', { name: `Restore ${TITLE} from the phone` })
    .click();
  await expect(page).toHaveURL(/\?restored=1$/);
  await expect(page.locator(`a[href="${postPath}"]`).first()).toContainText(
    'Draft'
  );
});

test('a legal page has no settings and cannot be taken down', async ({
  page,
}) => {
  await page.goto(POLICIES);
  await page.getByRole('link', { name: 'Edit Return Policy' }).first().click();
  await page.waitForLoadState('load');

  await expect(body(page)).toContainText('from the stubbed WordPress');
  await expect(page.getByText('Post settings')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Unpublish' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Move to Trash' })).toHaveCount(
    0
  );
});

/**
 * The server does what was asked and the phone never hears of it. Returns how
 * many times it was asked, and stops after `times`.
 */
async function loseAnswers(page: Page, times: number) {
  let asked = 0;
  await page.route('**/api/admin/post-publish', async (route) => {
    if (asked++ >= times) return route.continue();
    await route.fetch();
    await route.abort('connectionreset');
  });
  return () => asked;
}

test('says a post is published when the first answer is lost', async ({
  page,
  baseURL,
}) => {
  await setSource(page, baseURL!, 'admin');
  await newPost(page);
  await saved(page, () => titleBox(page).fill(`${TITLE} lost once`));
  await saved(page, async () => {
    await body(page).click();
    await page.keyboard.type(BODY);
  });
  const asked = await loseAnswers(page, 1);

  await publish(page);

  expect(asked()).toBe(2);
  await expect(page.locator('[data-post-status]')).toHaveText('Published');
});

test('carries on after both answers to a publish are lost', async ({
  page,
  baseURL,
}) => {
  await setSource(page, baseURL!, 'admin');
  await newPost(page);
  await saved(page, () => titleBox(page).fill(`${TITLE} lost twice`));
  await saved(page, async () => {
    await body(page).click();
    await page.keyboard.type(BODY);
  });
  await loseAnswers(page, 2);

  await page.locator('[data-publish]').click();
  await page.locator('#admin-confirm-ok').click();
  await expect(page.locator('[data-notice]')).toContainText(
    'may or may not be published'
  );

  // It was: what is typed now is saved over it, not refused.
  await saved(page, () => titleBox(page).fill(`${TITLE} typed after`));
  await expect(page.locator('[data-conflict]')).toBeHidden();
  await expect(page.locator('[data-post-status]')).toHaveText(
    'Published · unpublished changes'
  );
  await expect(page.locator('[data-publish]')).toHaveText('Publish changes');

  await publish(page);
  await expect(page.locator('[data-post-status]')).toHaveText('Published');
});

test('still refuses a publish when another device saved in between', async ({
  page,
  context,
  baseURL,
}) => {
  await setSource(page, baseURL!, 'admin');
  const path = await newPost(page);
  await saved(page, () => titleBox(page).fill(`${TITLE} two devices`));
  await saved(page, async () => {
    await body(page).click();
    await page.keyboard.type(BODY);
  });
  const other = await context.newPage();
  await openEditor(other, path);
  await saved(other, () => titleBox(other).fill(`${TITLE} newer elsewhere`));
  await other.close();

  await page.locator('[data-publish]').click();
  await page.locator('#admin-confirm-ok').click();

  await expect(page.locator('[data-conflict]')).toBeVisible();
  await openEditor(page, path);
  await expect(page.locator('[data-post-status]')).toHaveText('Draft');
  await expect(titleBox(page)).toHaveValue(`${TITLE} newer elsewhere`);
});

test('offers an event back after the page was dropped with the form open', async ({
  page,
  context: tab,
  baseURL,
}) => {
  await setSource(page, baseURL!, 'admin');
  const path = await newPost(page);
  const form = page.getByRole('dialog', { name: /event/i });
  await insert(page, 'Add event');
  await form.getByLabel('Name').fill('Night ride');
  await form.getByLabel('Date').fill('2999-03-03');

  // As iOS drops a tab: without the form saving or asking anything.
  await page.close({ runBeforeUnload: false });
  const again = await tab.newPage();
  await openEditor(again, path);

  const banner = again.locator('[data-event-kept]');
  await expect(banner).toContainText('“Night ride”');
  await banner.getByRole('button', { name: 'Open it' }).click();
  const reopened = again.getByRole('dialog', { name: /event/i });
  await expect(reopened.getByLabel('Name')).toHaveValue('Night ride');
  await expect(reopened.getByLabel('Date')).toHaveValue('2999-03-03');
  await saved(again, () =>
    reopened.getByRole('button', { name: 'Save' }).click()
  );
  await expect(again.locator('[data-editor] [data-event]')).toContainText(
    'Night ride'
  );
  await expect(banner).toBeHidden();
});

/** Screenshots to look at by eye, when asked for. */
async function shot(page: Page, name: string) {
  const folder = process.env.POSTS_SHOTS;
  if (folder) await page.screenshot({ path: `${folder}/task-6-${name}.png` });
}

/** Where the page has come to rest: the site scrolls smoothly. */
const restingScroll = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        let last = window.scrollY;
        let still = 0;
        const look = () => {
          still = window.scrollY === last ? still + 1 : 0;
          last = window.scrollY;
          if (still < 10) requestAnimationFrame(look);
          else resolve(last);
        };
        requestAnimationFrame(look);
      })
  );

/** At least 44px each way, and all of it on the screen. */
/** A card's action is drawn 34px tall; a tap 8px above it must still land. */
async function tappableSmall(locator: Locator, name: string) {
  await expect(locator, name).toBeInViewport({ ratio: 1 });
  const landed = await locator.evaluate((el) => {
    const box = el.getBoundingClientRect();
    return el.contains(
      document.elementFromPoint(box.x + box.width / 2, box.y - 8)
    );
  });
  expect(landed, name).toBe(true);
}

async function thumbSized(locator: Locator, name: string) {
  const box = (await locator.boundingBox())!;
  expect(box.width, name).toBeGreaterThanOrEqual(44);
  expect(box.height, name).toBeGreaterThanOrEqual(44);
  await expect(locator, name).toBeInViewport({ ratio: 1 });
}

const picker = (page: Page) =>
  page.getByRole('dialog', { name: 'Add Products' });
const offered = (page: Page) =>
  picker(page).getByRole('list', { name: 'Products' });
const quickView = (page: Page) => page.locator('#quick-view-panel');

test('sells a Product from an article, through Quick view', async ({
  page,
  baseURL,
}) => {
  await setSource(page, baseURL!, 'admin');
  await newPost(page);
  await titleBox(page).fill(`${TITLE} product`);
  await body(page).click();
  await page.keyboard.type('Grab one.');

  await insert(page, 'Add product');
  await expect(picker(page)).toBeVisible();
  await picker(page).getByRole('searchbox').fill('Test Tee');
  const rows = offered(page).getByRole('listitem');
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText('$25.00');
  const card = rows.getByRole('button', { name: /Test Tee/ });
  await card.click();
  await expect(card).toHaveAttribute('aria-pressed', 'true');
  for (const width of [360, 390]) {
    await page.setViewportSize({ width, height: 844 });
    for (const control of [
      picker(page).getByRole('button', { name: 'Cancel' }),
      picker(page).getByRole('button', { name: 'Add (1)' }),
      picker(page).getByRole('searchbox'),
      picker(page).getByRole('combobox', { name: 'Brand' }),
      picker(page).getByText('In stock only'),
      picker(page).getByRole('button', { name: 'Remove Test Tee' }),
      card,
    ]) {
      await thumbSized(control, `picker at ${width}px`);
    }
  }
  await shot(page, 'picker');
  await saved(page, () =>
    picker(page).getByRole('button', { name: 'Add (1)' }).click()
  );
  await expect(page.locator('[data-products]')).toContainText('Test Tee');
  await thumbSized(
    page.getByRole('button', { name: 'Remove Test Tee' }),
    'Remove'
  );

  // The preview shows the same, and its own bar stays out of Quick view's way.
  const preview = await inNewTab(
    page,
    page.getByRole('link', { name: 'Preview' })
  );
  await expect(preview).toHaveURL(/\/preview\//);
  // Phones have no Quick view: there the card opens the product page.
  await preview.setViewportSize({ width: 768, height: 1024 });
  await preview.getByRole('button', { name: 'Quick view Test Tee' }).click();
  // Throws if anything lies over the lowest button.
  await preview.locator('#quick-view-full-details').click({ trial: true });
  await preview.getByRole('button', { name: 'Close quick view' }).click();
  await preview.close();

  await publish(page);
  const link = page
    .locator('[data-published]')
    .getByRole('link', { name: 'View post' });
  const path = (await link.getAttribute('href'))!;

  // Kept at the CDN, and purged when its Product changes. (A page whose
  // Products could not be loaded says `no-store`; a unit test covers that.)
  const sent = (await page.request.get(path)).headers();
  expect(sent['netlify-cdn-cache-control']).toContain('durable');
  expect(sent['netlify-cache-tag']?.split(',')).toEqual(
    expect.arrayContaining(['posts', 'product-TESTTEE0000000000000000AA'])
  );

  let asked = 0;
  page.on('request', (request) => {
    if (request.url().includes('/api/quick-view-product')) asked++;
  });
  // Reached as readers reach it: from the News page, without a new document.
  // The narrowest screens that have Quick view.
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.goto('/news');
  await page.waitForLoadState('load');
  await page.evaluate(() => Object.assign(window, { sameDocument: true }));
  const open = async () => {
    await page.locator(`a[href="${path}"]`).first().click();
    await expect(page).toHaveURL(new RegExp(`${path}$`));
    await expect(page.locator('.post-products')).toBeVisible();
    expect(await page.evaluate(() => 'sameDocument' in window)).toBe(true);
    // A tap during the page transition lands on the transition, and
    // Playwright then scrolls about looking for the button.
    await page.waitForFunction(
      () => !document.documentElement.hasAttribute('data-astro-transition')
    );
  };
  await open();

  const button = page.getByRole('button', { name: 'Quick view Test Tee' });
  await expect(button).toBeVisible();
  await button.scrollIntoViewIfNeeded();
  await tappableSmall(button, 'Quick view');
  await shot(page, 'article');

  // Closed, it is out of the way of a keyboard or a screen reader.
  await expect(quickView(page)).toHaveAttribute('inert', '');

  const tapQuickView = async () => {
    const before = asked;
    await button.click();
    await expect(page.locator('#quick-view-product')).toBeVisible();
    // Once, however many times the page has been arrived at.
    expect(asked - before).toBe(1);
  };
  const closed = async () => {
    await expect(quickView(page)).toHaveClass(/-translate-x-full/);
    await expect(page.locator('#quick-view-overlay')).toBeHidden();
    expect(await page.evaluate(() => document.body.style.overflow)).toBe('');
  };
  const attribute = (type: string, value: string) =>
    page.locator(
      `#quick-view-attributes button[data-attribute-type="${type}"][data-attribute-value="${value}"]`
    );

  await tapQuickView();
  const close = page.getByRole('button', { name: 'Close quick view' });
  const add = page.locator('#quick-view-add-to-cart');
  await shot(page, 'quick-view-768x1024');
  await thumbSized(close, 'close at 768x1024');
  await thumbSized(add, 'Add to Cart at 768x1024');
  const scrolled = await restingScroll(page);
  await close.click();
  await closed();
  expect(await restingScroll(page)).toBe(scrolled);

  // Away and back, on the smallest such screen.
  await page.goBack();
  await expect(page).toHaveURL(/\/news$/);
  await page.setViewportSize({ width: 640, height: 640 });
  // A card's Quick view label slides out when the pointer is on the card. A tap
  // on a button that is still moving makes Playwright retry, scrolling the page
  // differently each time, and this half checks that the page has not moved.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open();
  await button.scrollIntoViewIfNeeded();
  const before = await restingScroll(page);
  await tapQuickView();
  await thumbSized(close, 'close at 640x640');
  await thumbSized(add, 'Add to Cart at 640x640');
  await shot(page, 'quick-view-640x640');

  await attribute('color', 'White').click();
  await attribute('size', 'L').click();
  await expect(attribute('size', 'L')).toHaveAttribute('aria-pressed', 'true');
  await shot(page, 'quick-view-640x640-chosen');
  // The buttons stay put while the choices scroll.
  await thumbSized(add, 'Add to Cart after choosing');
  await thumbSized(close, 'close after choosing');

  await add.click();
  await expect(page.getByText('Added to cart')).toBeVisible();
  await expect(page.locator('#mobile-cart-count')).toHaveText('1');
  await expect(page.locator('#mobile-cart-count')).toBeVisible();
  await closed();
  await shot(page, 'added-640x640');
  expect(await restingScroll(page)).toBe(before);
  await page.mouse.wheel(0, -200);
  await expect
    .poll(() => page.evaluate(() => window.scrollY))
    .toBeLessThan(before);
});

test('flags a Product that has left the shop, and finds another', async ({
  page,
  baseURL,
}) => {
  await setSource(page, baseURL!, 'admin');
  const origin = new URL(baseURL!).origin;
  // Picked while it was there: the picker cannot offer it now.
  const draft = await page.request.post('/api/admin/post-create', {
    headers: { Origin: origin, Accept: 'application/json' },
    data: {
      content: {
        title: `${TITLE} gone`,
        doc: {
          type: 'doc',
          content: [
            {
              type: 'products',
              attrs: {
                items: [
                  { id: 'GONE0000000000000000000ZZ', name: 'Test Deck' },
                  { id: TEE.id, name: TEE.name },
                ],
              },
            },
          ],
        },
        section: 'shop-news',
        event: false,
        featured: false,
        tags: [],
        summary: '',
        cover: null,
      },
    },
  });
  const { id } = await draft.json();
  made.add(id);

  await page.goto(LIST);
  const row = page.getByRole('link', { name: new RegExp(`${TITLE} gone`) });
  await expect(row).toContainText('1 product missing');

  await openEditor(page, `${LIST}/${id}`);
  const block = page.locator('[data-products]');
  await expect(block).toContainText('not in the shop any more');
  await shot(page, 'editor-missing');

  // Published as it is, the page leaves it out.
  await publish(page);
  await viewPost(page);
  await expect(page.locator('.post-products .product-card')).toHaveCount(1);
  await expect(page.locator('.post-products')).not.toContainText('Test Deck');

  await openEditor(page, `${LIST}/${id}`);
  await block
    .getByRole('button', {
      name: 'Test Deck is not in the shop any more. Find it again',
    })
    .click();
  await expect(picker(page).getByRole('searchbox')).toHaveValue('Test Deck');
  await offered(page)
    .getByRole('button', { name: /Test Deck/ })
    .click();
  await saved(page, () =>
    picker(page).getByRole('button', { name: 'Add (1)' }).click()
  );
  await expect(block).not.toContainText('any more');

  await publish(page);
  await viewPost(page);
  const cards = page.locator('.post-products .product-card');
  await expect(cards).toHaveCount(2);
  await expect(cards.first()).toContainText(DECK.name);

  // One to a row on a phone, where the card is the link.
  await page.setViewportSize({ width: 360, height: 640 });
  const buttons = page.locator('.post-products .quick-view-trigger');
  await expect(buttons.first()).toBeHidden();
  await cards.first().scrollIntoViewIfNeeded();
  const [first, second] = await Promise.all(
    [0, 1].map((i) => cards.nth(i).boundingBox())
  );
  expect(second!.y).toBeGreaterThanOrEqual(first!.y + first!.height);
  expect(first!.x + first!.width).toBeLessThanOrEqual(360);
  await shot(page, 'article-grid-360x640');

  // Wider, each card has its own button.
  await page.setViewportSize({ width: 800, height: 900 });
  for (const i of [0, 1]) {
    await buttons.nth(i).scrollIntoViewIfNeeded();
    await tappableSmall(buttons.nth(i), `button ${i}`);
  }
});

test('keeps the Product search to the admin', async ({ page, context }) => {
  await context.clearCookies();
  const response = await page.request.get('/api/admin/product-search', {
    headers: { Accept: 'application/json' },
  });
  expect(response.status()).toBe(401);
});

test('says where a post can be filed and what the boxes do', async ({
  page,
}) => {
  await newPost(page);

  await expect(page.getByLabel('Section').locator('option')).toHaveText([
    'Shop News',
    'Classic Vid',
    'Community',
    'Contest',
    'Demo',
    'El Camino',
    'Industry News',
    'New Product',
    'Skate Camp',
    'Skate History',
    'Skate Jam',
    'Skate Lessons',
  ]);
  await expect(
    page.getByRole('switch', { name: 'Big card on home' })
  ).toHaveAccessibleDescription(
    'Replaces the last pick once this is published. With no pick, the newest post gets it.'
  );
  await expect(
    page.getByRole('switch', { name: 'Event', exact: true })
  ).toHaveAccessibleDescription(
    'Marks it as an event on News. Adding an event switches it on.'
  );
});

test('keeps the formatting bar above the text on a computer', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 700 });
  await newPost(page);
  const bar = page.getByRole('toolbar', { name: 'Formatting' });

  const barBox = (await bar.boundingBox())!;
  const textBox = (await body(page).boundingBox())!;
  expect(barBox.y + barBox.height).toBeLessThanOrEqual(textBox.y);

  // A long post: the bar follows down the page, under the Publish row.
  await body(page).click();
  for (let line = 0; line < 40; line += 1) await page.keyboard.press('Enter');
  for (const width of [1440, 800]) {
    await page.setViewportSize({ width, height: 700 });
    // Jumped to, not glided to: the site scrolls smoothly.
    await page.evaluate(() =>
      window.scrollTo({ top: 1000, behavior: 'instant' })
    );
    await expect
      .poll(async () => {
        const top = await page.locator('[data-editor-bar]').boundingBox();
        const box = await bar.boundingBox();
        // Null while sideRail.ts is moving the row after a resize.
        if (!top || !box) return Infinity;
        return Math.abs(box.y - (top.y + top.height));
      })
      .toBeLessThan(1);
    await expect(
      bar.getByRole('button', { name: 'Add product' })
    ).toBeInViewport();
  }
});

test('keeps the cursor out from under the bars on a computer', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 700 });
  await newPost(page);
  await body(page).click();
  for (let line = 0; line < 40; line += 1) await page.keyboard.press('Enter');
  // Back up the post with the keyboard, past the top of the window.
  let lowest = Infinity;
  const bar = page.locator('[data-toolbar]');
  for (let line = 0; line < 38; line += 1) {
    await page.keyboard.press('ArrowUp');
    await page.evaluate(() => new Promise((done) => setTimeout(done, 60)));
    const under = (await bar.boundingBox())!;
    const cursor = await page.evaluate(() => {
      const node = window.getSelection()!.anchorNode!;
      const element = node instanceof Element ? node : node.parentElement!;
      return element.getBoundingClientRect().top;
    });
    lowest = Math.min(lowest, cursor - (under.y + under.height));
  }
  expect(lowest).toBeGreaterThanOrEqual(0);
});

test('puts the controls beside the text on a wide screen', async ({ page }) => {
  await newPost(page);
  const rail = page.getByRole('complementary', {
    name: 'Publishing and post settings',
  });
  await expect(rail).toBeHidden();

  await page.setViewportSize({ width: 1440, height: 700 });
  // The Publish row stays where it is, over both columns.
  await expect(rail.locator('[data-publish]')).toHaveCount(0);
  for (const part of ['[data-cover]', '[data-field=section]']) {
    await expect(rail.locator(part)).toHaveCount(1);
  }
  const text = (await body(page).boundingBox())!;
  expect((await rail.boundingBox())!.x).toBeGreaterThan(text.x + text.width);

  // And back where they were, under the text.
  await page.setViewportSize({ width: 390, height: 844 });
  // By its attribute: a hidden rail has no role, moved out of or not.
  await expect(page.locator('[data-editor-rail] [data-cover]')).toHaveCount(0);
  const cover = (await page.locator('[data-cover]').boundingBox())!;
  const title = (await titleBox(page).boundingBox())!;
  expect(cover.y).toBeGreaterThan(title.y);
});

test('keeps Preview and Publish in reach in a long post', async ({ page }) => {
  await newPost(page);
  await body(page).click();
  for (let line = 0; line < 40; line += 1) await page.keyboard.press('Enter');

  const row = page.locator('[data-editor-bar]');
  for (const width of [360, 390, 1440]) {
    await page.setViewportSize({ width, height: 700 });
    await page.evaluate(() =>
      window.scrollTo({ top: 1000, behavior: 'instant' })
    );
    await expect
      .poll(async () => {
        const header = (await page.locator('header').first().boundingBox())!;
        const box = (await row.boundingBox())!;
        return Math.abs(box.y - (header.y + header.height));
      })
      .toBeLessThan(1);
    for (const control of ['[data-preview]', '[data-publish]']) {
      await expect(page.locator(control)).toBeInViewport({ ratio: 1 });
    }
    // One row: what it says beside the buttons never makes it taller.
    expect((await row.boundingBox())!.height).toBeLessThanOrEqual(58);
  }

  // A title and no text: Publish is on, and says what is missing where it can
  // be read, not off the top.
  await expect(page.locator('[data-publish]')).toBeDisabled();
  await titleBox(page).fill(`${TITLE} no text`);
  await page.evaluate(() =>
    window.scrollTo({ top: 1000, behavior: 'instant' })
  );
  await page.locator('[data-publish]').click();
  await expect(page.locator('[data-problems]')).toBeInViewport({ ratio: 1 });
  await expect
    .poll(async () => {
      const under = (await row.boundingBox())!;
      const box = (await page.locator('[data-problems]').boundingBox())!;
      return box.y - (under.y + under.height);
    })
    .toBeGreaterThanOrEqual(0);
});

test('keeps the formatting bar at the bottom on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await newPost(page);

  const box = (await page
    .getByRole('toolbar', { name: 'Formatting' })
    .boundingBox())!;
  expect(Math.round(box.y + box.height)).toBe(844);
});

test('lays Products out the way the block says', async ({ page, baseURL }) => {
  // A dozen page loads, which do not fit in 30s on CI.
  test.slow();
  await setSource(page, baseURL!, 'admin');
  const path = await newPost(page);
  const id = path.split('/').pop()!;
  await titleBox(page).fill(`${TITLE} layouts`);
  await body(page).click();
  await insert(page, 'Add product');
  for (const name of ['Test Tee', 'Test Deck', 'Promo Tee']) {
    await picker(page).getByRole('searchbox').fill(name);
    await offered(page)
      .getByRole('button', { name: new RegExp(name) })
      .click();
  }
  await saved(page, () =>
    picker(page).getByRole('button', { name: 'Add (3)' }).click()
  );

  const layout = page.getByRole('group', { name: 'Layout' });
  await page.setViewportSize({ width: 390, height: 844 });
  for (const name of ['Grid layout', 'Swipe row layout', 'List layout']) {
    await thumbSized(layout.getByRole('button', { name }), name);
  }

  for (const [name, shows] of [
    ['Swipe row layout', 'div.post-products.overflow-x-auto'],
    ['List layout', 'ul.post-products > li'],
  ]) {
    await openEditor(page, `${LIST}/${id}`);
    await saved(page, () => layout.getByRole('button', { name }).click());
    for (const width of [390, 768, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(`${LIST}/preview/${id}`);
      await page.waitForLoadState('load');
      await expect(page.locator(shows).first()).toBeVisible();
      // Only the row itself scrolls sideways, never the page.
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - innerWidth
        )
      ).toBe(0);
      await page.locator('.post-products').scrollIntoViewIfNeeded();
      // A list of Products is not a bulleted list of words: no indent.
      await expect(page.locator('.post-products')).toHaveCSS(
        'padding-left',
        '0px'
      );
      await page.screenshot({
        path: `${process.env.TOUR_OUT ?? 'test-results-stub'}/${name.split(' ')[0]}-${width}.png`,
      });
      // On the card or the row, from 640px; a phone has none.
      const button = page.locator(
        '.post-products .quick-view-trigger[aria-label*="Test Deck"]'
      );
      if (width < 640) {
        await expect(button).toBeHidden();
        continue;
      }
      await button.click();
      await expect(quickView(page)).toBeVisible();
      await page.getByRole('button', { name: 'Close quick view' }).click();
    }
    await page.setViewportSize({ width: 390, height: 844 });
  }
  await openEditor(page, `${LIST}/${id}`);
  await page.locator('[data-products]').screenshot({
    path: `${process.env.TOUR_OUT ?? 'test-results-stub'}/editor-block.png`,
  });
  await page.request.post('/api/admin/post-delete', { form: { id } });
});

test('edits a post with its photo, link and video', async ({
  page,
  baseURL,
}) => {
  const shot = (name: string) =>
    page.screenshot({
      path: `${process.env.TOUR_OUT ?? 'test-results-stub'}/${name}.png`,
    });
  await setSource(page, baseURL!, 'admin');
  await page.setViewportSize({ width: 390, height: 844 });
  const title = `${TITLE} quick fixes`;
  const path = await newPost(page);
  const id = path.split('/').pop()!;

  // Nothing typed yet: no row to see in the list.
  const listed = page.locator(`a[href="${path}"]`).first();
  await page.goto(LIST);
  await expect(listed).toBeHidden();
  // Unless this phone still holds text that never got through.
  await page.evaluate(
    (key) => localStorage.setItem(key, '{}'),
    `post-draft:${id}`
  );
  await page.reload();
  await expect(listed).toBeVisible();
  await page.evaluate(
    (key) => localStorage.removeItem(key),
    `post-draft:${id}`
  );
  await openEditor(page, path);

  await titleBox(page).fill(title);
  await body(page).click();
  await page.keyboard.type('Come and see.');

  const box = page.getByRole('dialog', { name: 'Add a link' });
  await page.getByRole('button', { name: 'Link', exact: true }).click();
  await box.getByLabel('Address').fill('nope');
  await box.getByRole('button', { name: 'Add link' }).click();
  await expect(box.getByRole('alert')).toContainText('That link will not work');
  await expect(box.getByRole('button', { name: 'Remove link' })).toBeHidden();
  await thumbSized(box.getByRole('button', { name: 'Add link' }), 'Add link');
  await shot('link-box');
  await box.getByLabel('Address').fill('example.com');
  await saved(page, () => box.getByLabel('Address').press('Enter'));
  await expect(body(page).locator('a')).toHaveAttribute(
    'href',
    'https://example.com'
  );

  await body(page).click();
  await page.keyboard.press('End');
  await saved(page, async () =>
    pick(page, 'Add photo', [await png('inside.png', '#c00')])
  );

  await insert(page, 'Add video');
  await page.getByRole('button', { name: 'Paste a link' }).click();
  const video = page.getByRole('dialog', { name: 'Add a video' });
  await video.getByLabel('Address').fill('https://youtu.be/dQw4w9WgXcQ');
  await saved(page, () =>
    video.getByRole('button', { name: 'Add video' }).click()
  );

  const embed = page.locator('[data-editor] [data-embed]');
  const up = embed.getByRole('button', { name: 'Move up' });
  await thumbSized(up, 'Move up');
  await saved(page, () => up.click());
  const order = () =>
    page
      .locator('[data-editor] [data-embed], [data-editor] [data-photo]')
      .evaluateAll((all) =>
        all.map((one) => (one.hasAttribute('data-embed') ? 'video' : 'photo'))
      );
  expect(await order()).toEqual(['video', 'photo']);
  await embed.scrollIntoViewIfNeeded();
  await shot('move-buttons');

  await page.evaluate(() => scrollTo(0, 0));
  await expect(
    page.getByRole('button', { name: 'Add a cover photo' })
  ).toBeVisible();
  await shot('editor-top');

  // The photo inside stands in as the cover, so nothing is warned of.
  await page.locator('[data-publish]').click();
  await expect(page.locator('#admin-confirm')).toContainText(
    'Publish this post?'
  );
  await expect(page.locator('#admin-confirm')).not.toContainText(
    'No cover photo'
  );
  await page.locator('#admin-confirm-ok').click();
  await expect(page).toHaveURL(/\?published=1$/);
  await page.goto('/news');
  await expect(
    page.getByRole('link', { name: title }).locator('img').first()
  ).toHaveAttribute('src', /media/);
  await shot('news-card');

  await page.request.post('/api/admin/post-delete', { form: { id } });
});

test('finds posts by view, word and event date', async ({ page, baseURL }) => {
  await setSource(page, baseURL!, 'admin');
  const title = `${TITLE} finder`;
  const path = await newPost(page);
  const id = path.split('/').pop()!;
  await saved(page, () => titleBox(page).fill(title));
  await body(page).click();
  await insert(page, 'Add event');
  const form = page.getByRole('dialog', { name: /event/i });
  await form.getByLabel('Name', { exact: true }).fill('Stub Jam');
  await form.getByLabel('Date').fill('2099-01-09');
  await saved(page, () => form.getByRole('button', { name: 'Save' }).click());

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(LIST);
  const tabs = page.getByRole('navigation', { name: 'Show' });
  const row = page.locator(`a[href="${path}"]`).first();
  for (const name of ['All', 'Published', 'Not published', 'Events']) {
    await thumbSized(
      tabs.getByRole('link', { name: new RegExp(`^${name} \\d+$`) }),
      name
    );
  }
  await expect(row).toContainText('Event Jan 9, 2099');

  await tabs.getByRole('link', { name: /^Published \d+$/ }).click();
  await expect(row).toHaveCount(0);
  await tabs.getByRole('link', { name: 'Events' }).click();
  await expect(
    page
      .getByRole('region', { name: 'Upcoming' })
      .locator(`a[href="${path}"]`)
      .first()
  ).toBeVisible();
  await page.screenshot({
    path: `${process.env.TOUR_OUT ?? 'test-results-stub'}/list-events.png`,
  });

  const search = page.getByRole('searchbox', { name: 'Search' });
  await search.fill('stub jam');
  await expect(row).toBeVisible();
  await search.fill('nothing like this');
  await expect(row).toBeHidden();
  await expect(page.getByText('Nothing here matches.')).toBeVisible();
  await search.fill('');
  await expect(row).toBeVisible();

  await tabs.getByRole('link', { name: 'All' }).click();
  await page.screenshot({
    path: `${process.env.TOUR_OUT ?? 'test-results-stub'}/list-all.png`,
  });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  ).toBe(0);

  await page.request.post('/api/admin/post-delete', { form: { id } });
});

test('keeps a pasted address on the screen, and a search easy to clear', async ({
  page,
  baseURL,
}) => {
  await setSource(page, baseURL!, 'admin');
  const headers = {
    Origin: new URL(baseURL!).origin,
    Accept: 'application/json',
  };
  const address = `https://example.com/${'spot'.repeat(40)}`;
  const text = [{ type: 'text', text: address }];
  const paragraph = { type: 'paragraph', content: text };
  const draft = await page.request.post('/api/admin/post-create', {
    headers,
    data: {
      content: {
        title: `${TITLE} address`,
        doc: {
          type: 'doc',
          content: [
            paragraph,
            { type: 'heading', attrs: { level: 2 }, content: text },
            {
              type: 'bulletList',
              content: [{ type: 'listItem', content: [paragraph] }],
            },
          ],
        },
        section: 'shop-news',
        event: false,
        featured: false,
        tags: [],
        summary: '',
        cover: null,
      },
    },
  });
  const { id, etag } = await draft.json();
  made.add(id);
  await page.request.post('/api/admin/post-publish', {
    headers,
    form: { id, etag },
  });

  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto('/news?search=address');
  const clear = page.getByRole('button', { name: 'Clear search' });
  const box = (await clear.boundingBox())!;
  expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(24);

  await page.goto(
    (await page
      .locator('a', { hasText: `${TITLE} address` })
      .first()
      .getAttribute('href'))!
  );
  await expect(page.locator('.post-body h2')).toBeVisible();
  const cut = await page
    .locator('.post-body :is(p, h2, li)')
    .evaluateAll(
      (all) => all.filter((el) => el.scrollWidth > el.clientWidth + 1).length
    );
  expect(cut).toBe(0);
});

test('copies a post from the list, then throws the copy away', async ({
  page,
  baseURL,
}) => {
  await setSource(page, baseURL!, 'admin');
  const title = `${TITLE} to copy`;
  await newPost(page);
  await saved(page, () => titleBox(page).fill(title));

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(LIST);
  await page.waitForLoadState('load');
  const menu = (name: string) =>
    page.getByRole('listitem').filter({
      has: page.locator(`summary[aria-label="More for ${name}"]`),
    });
  const original = menu(title);
  await original.locator('summary').click();
  await original.getByRole('button', { name: 'Duplicate' }).click();
  await expect(titleBox(page)).toHaveValue(`${title} (copy)`);

  await page.goto(LIST);
  await page.waitForLoadState('load');
  const copy = menu(`${title} (copy)`);
  await copy.locator('summary').click();
  await copy.getByRole('button', { name: 'Move to Trash' }).click();
  await page.locator('#admin-confirm-ok').click();
  await expect(page).toHaveURL(/trashed=1/);
  // The URL changes before the page's scripts run: without this the next
  // Move to Trash can post without asking.
  await page.waitForLoadState('load');
  await expect(copy).toHaveCount(0);

  await original.locator('summary').click();
  await original.getByRole('button', { name: 'Move to Trash' }).click();
  await page.locator('#admin-confirm-ok').click();
  await expect(original).toHaveCount(0);
});

test('"needs a fix" shows only the posts that do, and puts the rest back', async ({
  page,
}) => {
  // A title and no cover photo is something to fix
  const path = await newPost(page);
  made.add(path.split('/').pop()!);
  await page.getByRole('textbox', { name: 'Title' }).fill(`${TITLE} no cover`);
  await expect(page.getByText('Saved ✓')).toBeVisible();

  await page.goto(LIST);
  await page.waitForLoadState('load');
  const rows = page.locator('li[data-search]:visible');
  const all = await rows.count();
  const button = page.locator('[data-post-fix]');
  const toFix = Number((await button.innerText()).match(/\d+/)![0]);
  expect(toFix).toBeLessThan(all);

  await button.click();
  await expect(rows).toHaveCount(toFix);
  await expect(button).toContainText('Show all posts');
  await button.click();
  await expect(rows).toHaveCount(all);
});

test('has one big card on home, moved from the list and from the editor', async ({
  page,
  baseURL,
}) => {
  await setSource(page, baseURL!, 'admin');
  const first = `${TITLE} big one`;
  const second = `${TITLE} big two`;
  const third = `${TITLE} big three`;
  const paths: string[] = [];
  const write = async (title: string) => {
    paths.push(await newPost(page));
    await saved(page, () => titleBox(page).fill(title));
    await saved(page, () => body(page).fill(BODY));
  };
  const big = async (title: string) => {
    await page.goto('/');
    await expect(page.locator('.banner-card').first()).toContainText(title);
  };
  const flip = async () => {
    const answer = page.waitForResponse('**/api/admin/big-card');
    await page.getByRole('switch', { name: 'Big card on home' }).click();
    expect((await answer).ok()).toBe(true);
  };
  const rows = page.locator('li[data-search]:visible');
  const marked = page.locator('li[data-search]:visible [data-featured]');

  await write(first);
  await publish(page);
  await write(second);
  await publish(page);

  // The older of the two, from the list
  await page.goto(LIST);
  await page.waitForLoadState('load');
  const row = rows.filter({
    has: page.locator(`summary[aria-label="More for ${first}"]`),
  });
  await row.locator('summary').click();
  await row.getByRole('button', { name: 'Make big card on home' }).click();
  await expect(page).toHaveURL(/bigcard=1/);
  await expect(rows.first()).toContainText(first);
  await expect(rows.first()).toContainText('Big card · picked');
  await expect(marked).toHaveCount(1);
  await shot(page, 'list-big-card');
  await big(first);

  // A live post's switch moves it at once
  await openEditor(page, paths[1]);
  await flip();
  await expect(page.locator('#admin-toast')).toContainText(
    'Picked as the big card on home.'
  );
  await expect(page.locator('#admin-toast')).toHaveCSS('opacity', '1');
  await shot(page, 'big-card-toast');
  await big(second);

  // A draft's waits until it is published
  await write(third);
  await flip();
  await big(second);
  await openEditor(page, paths[2]);
  await publish(page);
  await big(third);

  // The first has let go of it, and letting go of the last brings none back
  await openEditor(page, paths[0]);
  const box = page.getByRole('switch', { name: 'Big card on home' });
  await expect(box).not.toBeChecked();
  await openEditor(page, paths[2]);
  await expect(box).toBeChecked();
  await flip();
  await page.goto(LIST);
  await expect(rows.first()).toContainText(third);
  await expect(rows.first()).toContainText('Big card · newest');
  await expect(marked).toHaveCount(1);
});

test('edits the sections, and moves the posts of one it removes', async ({
  page,
  baseURL,
}) => {
  await setSource(page, baseURL!, 'admin');
  const name = `Team ${RUN}`;
  const renamed = `Riders ${RUN}`;
  const title = `${TITLE} in a section`;
  const row = (label: string) =>
    page
      .locator('[data-section-row]')
      .filter({ has: page.getByLabel(`Move ${label} up`) });
  const open = async () => {
    await page.goto('/admin/content/sections');
    await page.waitForLoadState('load');
  };

  await page.goto(LIST);
  await page.getByRole('link', { name: 'Edit sections' }).click();
  await page.waitForLoadState('load');
  await page.getByText('Add a section').click();
  await page.locator('#new-section').fill(name);
  await page.getByRole('button', { name: 'Add section' }).click();
  await expect(page).toHaveURL(/saved=add/);
  await page.waitForLoadState('load');

  // In place: the page is not loaded again, and the arrow keeps the focus
  const rows = page.locator('[data-section-row]');
  const last = (await rows.count()) - 1;
  await expect(rows.nth(last)).toContainText(name);
  await page.getByLabel(`Move ${name} up`).click();
  await expect(rows.nth(last - 1)).toContainText(name);
  await expect(page.getByLabel(`Move ${name} up`)).toBeFocused();

  // A post in it, which News then offers as a filter
  await newPost(page);
  await saved(page, () => titleBox(page).fill(title));
  await saved(page, () => body(page).fill(BODY));
  await saved(page, () =>
    page.getByLabel('Section').selectOption({ label: name })
  );
  await publish(page);

  await open();
  await expect(row(name)).toContainText('1 post');
  await row(name).locator('summary').click();
  await shot(page, 'sections');
  await row(name).getByLabel('Name').fill(renamed);
  await row(name).getByRole('button', { name: 'Save name' }).click();
  await expect(page).toHaveURL(/saved=rename/);
  const filters = page.locator('input[name="categories"]');
  const slug = name.toLowerCase().replace(' ', '-');
  await page.goto(`/news?categories=${slug}`);
  await expect(page.locator('main')).toContainText(title);
  await expect(page.locator('main')).toContainText(renamed);

  await open();
  await row(renamed).locator('summary').click();
  await row(renamed)
    .getByLabel(/Move its 1 post to/)
    .selectOption({ label: 'Contest' });
  await row(renamed)
    .getByRole('button', { name: /^Remove/ })
    .click();
  await page.locator('#admin-confirm-ok').click();
  await expect(page).toHaveURL(/saved=remove/);
  await expect(page.getByLabel(`Move ${renamed} up`)).toHaveCount(0);
  await page.goto('/news?categories=contest');
  await expect(page.locator('main')).toContainText(title);
  await expect(filters.and(page.locator(`[value="${slug}"]`))).toHaveCount(0);
});
