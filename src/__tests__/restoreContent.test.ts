// @vitest-environment node
/**
 * scripts/restore-content.mjs, against the local Blobs server that Netlify
 * ships: real requests, throwaway folders. It writes to a live site, so it must
 * not replace anything, nor report success for part of a copy.
 */
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { getStore } from '@netlify/blobs';
import { BlobsServer } from '@netlify/blobs/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readArguments, restore } from '../../scripts/restore-content.mjs';

const TOKEN = 'nfp_test-token-value';
const PHOTO = new Uint8Array([0xff, 0xd8, 0xff, 0x00, 0x80, 0x0d, 0x0a, 0xfe]);
const COVER = 'c'.repeat(32);
const DRAFT_COVER = 'd'.repeat(32);

let scratch: string;
let server: BlobsServer;
let edgeURL: string;
let output: string[];
let folder: string;

const say = (line: string) => void output.push(line);
const said = () => output.join('\n');

type Options = { name: string; siteID: string; token: string };
const open = (options: Options) =>
  getStore({ ...options, edgeURL, uncachedEdgeURL: edgeURL });
/** The script only ever calls it with an object. */
const opening = (by: (options: Options) => unknown) => by as typeof getStore;
const on = (siteID: string, name: string) =>
  open({ name, siteID, token: TOKEN });

const content = (title: string, over = {}) => ({
  title,
  doc: { type: 'doc', content: [] },
  section: 'shop-news',
  cover: null,
  ...over,
});
const live = (id: string, over = {}) => ({
  id,
  kind: 'post',
  slug: `${id}-slug`,
  draft: content(id),
  published: content(id),
  publishedAt: '2026-05-01T12:00:00.000Z',
  modifiedAt: '2026-05-02T12:00:00.000Z',
  trashedAt: null,
  ...over,
});
const listed = ({ id, kind, slug }: ReturnType<typeof live>, at?: string) => ({
  id,
  kind,
  slug,
  publishedAt: at ?? '2026-05-01T12:00:00.000Z',
  updatedAt: '2026-05-02T12:00:00.000Z',
});

const run = (over = {}) =>
  restore({
    folder,
    write: true,
    env: { NETLIFY_SITE_ID: 'production', NETLIFY_AUTH_TOKEN: TOKEN },
    open: opening(open),
    log: say,
    complain: say,
    ...over,
  });

const keys = async (siteID: string, name: string) =>
  (await on(siteID, name).list()).blobs.map(({ key }) => key).sort();
const index = async (): Promise<{ id: string }[]> =>
  on('production', 'posts').get('index', { type: 'json' });

beforeEach(async () => {
  scratch = mkdtempSync(join(tmpdir(), 'restore-content-'));
  output = [];
  server = new BlobsServer({
    directory: join(scratch, 'blobs'),
    token: TOKEN,
    logger: () => {},
  });
  const { port } = await server.start();
  edgeURL = `http://localhost:${port}`;

  const staging = on('staging', 'posts');
  const first = live('first', {
    draft: content('Not said yet', { cover: { mediaId: DRAFT_COVER } }),
    published: content('first', { cover: { mediaId: COVER } }),
  });
  const example = live('example');
  await staging.setJSON('post/first', first);
  await staging.setJSON('post/example', example);
  await staging.setJSON(
    'post/draft',
    live('draft', { slug: null, published: null, publishedAt: null })
  );
  await staging.setJSON('version/first/2026-05-02T12:00:00.000Z', content('v'));
  await staging.setJSON('index', [listed(example), listed(first)]);
  for (const id of [COVER, DRAFT_COVER]) {
    await on('staging', 'media').set(id, PHOTO.buffer);
  }
  const settings = on('staging', 'site-content-settings');
  await settings.setJSON('post-sections', { list: [], moved: {} });
  await settings.setJSON('big-card', { id: 'first', next: null });
  await settings.setJSON('news-source', 'admin');

  folder = join(scratch, 'backup');
  await saveBackup();
});

/** What backup-content.mjs writes for the staging stores. */
async function saveBackup() {
  const blobs = [];
  for (const store of ['posts', 'media', 'site-content-settings']) {
    for (const key of await keys('staging', store)) {
      const file = `${store}/${key}${store === 'media' ? '' : '.json'}`;
      const bytes = await on('staging', store).get(key, {
        type: 'arrayBuffer',
      });
      mkdirSync(dirname(join(folder, file)), { recursive: true });
      writeFileSync(join(folder, file), Buffer.from(bytes));
      blobs.push({ store, key, file, metadata: {} });
    }
  }
  writeFileSync(
    join(folder, 'manifest.json'),
    JSON.stringify({ siteID: 'staging', complete: true, blobs, failed: [] })
  );
}

afterEach(async () => {
  await server.stop();
  rmSync(scratch, { recursive: true, force: true });
});

describe('restore-content', () => {
  it('puts everything on an empty site, byte for byte', async () => {
    expect(await run()).toBe(true);

    expect(await keys('production', 'posts')).toEqual(
      await keys('staging', 'posts')
    );
    for (const key of await keys('staging', 'posts')) {
      expect(
        await on('production', 'posts').get(key, { type: 'json' })
      ).toEqual(await on('staging', 'posts').get(key, { type: 'json' }));
    }
    const photo = await on('production', 'media').get(COVER, {
      type: 'arrayBuffer',
    });
    expect([...new Uint8Array(photo)]).toEqual([...PHOTO]);
    // Nothing reads the old switch any more.
    expect(await keys('production', 'site-content-settings')).toEqual([
      'big-card',
      'post-sections',
    ]);
  });

  it('copies nothing until told to write', async () => {
    expect(await run({ write: false })).toBe(true);

    expect(said()).toContain('first-slug');
    expect(said()).toContain('Nothing was copied');
    expect(await keys('production', 'posts')).toEqual([]);
    expect(await keys('production', 'media')).toEqual([]);
  });

  it('can take only what is on the site, without the examples', async () => {
    expect(await run({ published: true, skip: ['example-slug'] })).toBe(true);

    expect(await keys('production', 'posts')).toEqual(['index', 'post/first']);
    const post = await on('production', 'posts').get('post/first', {
      type: 'json',
    });
    expect(post.draft).toEqual(post.published);
    // Not the photo of a draft that stayed behind.
    expect(await keys('production', 'media')).toEqual([COVER]);
    expect((await index()).map(({ id }) => id)).toEqual(['first']);
  });

  it('leaves the big card out with the post it was', async () => {
    expect(await run({ skip: ['first-slug'] })).toBe(true);

    expect(await keys('production', 'site-content-settings')).toEqual([
      'post-sections',
    ]);
  });

  it('never replaces what the site has', async () => {
    const posts = on('production', 'posts');
    const theirs = live('first', { published: content('Newer') });
    const other = live('other');
    await posts.setJSON('post/first', theirs);
    await posts.setJSON('post/other', other);
    await posts.setJSON('index', [
      listed(other, '2026-06-01T12:00:00.000Z'),
      { ...listed(theirs), title: 'Newer' },
    ]);

    expect(await run()).toBe(true);

    expect(await posts.get('post/first', { type: 'json' })).toEqual(theirs);
    expect((await index()).map(({ id }) => id)).toEqual([
      'other',
      'first',
      'example',
    ]);
    expect((await index())[1]).toMatchObject({ title: 'Newer' });
  });

  it('can be run again, and lists posts a stopped run did not', async () => {
    expect(await run()).toBe(true);
    await on('production', 'posts').delete('index');

    expect(await run()).toBe(true);

    expect((await index()).map(({ id }) => id).sort()).toEqual([
      'example',
      'first',
    ]);
  });

  it('stops when another post has the same address', async () => {
    await on('production', 'posts').setJSON(
      'post/theirs',
      live('theirs', { slug: 'first-slug' })
    );

    expect(await run()).toBe(false);

    expect(said()).toContain('first-slug');
    expect(await keys('production', 'posts')).toEqual(['post/theirs']);
  });

  it('refuses a backup that is not complete', async () => {
    const path = join(folder, 'manifest.json');
    const manifest = JSON.parse(readFileSync(path, 'utf8'));
    writeFileSync(path, JSON.stringify({ ...manifest, complete: false }));

    expect(await run()).toBe(false);
    expect(said()).toContain('not complete');
    expect(await keys('production', 'posts')).toEqual([]);
  });

  it('writes nothing when a file of the backup is gone', async () => {
    rmSync(join(folder, 'media', COVER));

    expect(await run()).toBe(false);
    expect(await keys('production', 'posts')).toEqual([]);
  });

  it('refuses an address that is not in the backup', async () => {
    expect(await run({ skip: ['typo'] })).toBe(false);
    expect(said()).toContain('typo');
    expect(await keys('production', 'posts')).toEqual([]);
  });

  it('puts no post up when its photos could not be copied', async () => {
    const broken = (options: Options) => {
      const store = open(options);
      if (options.name !== 'media') return store;
      return Object.assign(store, {
        set: async () => {
          throw new Error(`bad header "Bearer ${TOKEN}"`);
        },
      });
    };

    expect(await run({ open: opening(broken) })).toBe(false);

    expect(said()).toContain('NOT COMPLETE');
    expect(said()).not.toContain(TOKEN);
    const copied = await keys('production', 'posts');
    expect(copied.filter((key) => !key.startsWith('version/'))).toEqual([]);
  });

  it('names posts whose Products need picking again', async () => {
    const products = content('first', {
      doc: { type: 'doc', content: [{ type: 'products', attrs: {} }] },
    });
    await on('staging', 'posts').setJSON(
      'post/first',
      live('first', { draft: products, published: products })
    );
    await saveBackup();

    await run({ write: false });
    expect(said()).toMatch(/first-slug.*has Products/);
    expect(said()).not.toMatch(/example-slug.*has Products/);
  });

  it('names a missing variable', async () => {
    expect(await run({ env: { NETLIFY_SITE_ID: 'production' } })).toBe(false);
    expect(said()).toContain('NETLIFY_AUTH_TOKEN');
  });
});

describe('the command line', () => {
  it('reads its options', () => {
    expect(
      readArguments(['backups/x', '--published', '--skip=a,b', '--write'])
    ).toEqual({
      folder: 'backups/x',
      published: true,
      skip: ['a', 'b'],
      write: true,
    });
  });

  it.each([[[]], [['a', 'b']], [['a', '--publish']]])(
    'refuses %j',
    (args: string[]) => {
      expect(readArguments(args)).toBeNull();
    }
  );
});
