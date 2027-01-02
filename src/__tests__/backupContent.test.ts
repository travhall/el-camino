// @vitest-environment node
/**
 * scripts/backup-content.mjs: the copy of the posts and photos taken before a
 * bulk change. These are the only copy of what the shop writes, so it must not
 * report success for part of one, or write over an earlier one.
 */
import { spawnSync } from 'node:child_process';
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  existsSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

interface Blob {
  bytes: Uint8Array;
  metadata?: Record<string, unknown>;
}

const fake = vi.hoisted(() => {
  const stores: Record<string, Map<string, unknown>> = {};
  /** `<store>` cannot be listed, or `<store>/<key>` cannot be read. */
  const broken = new Map<string, string>();
  /** Keys that are listed but gone by the time they are read. */
  const gone = new Set<string>();

  const getStore = vi.fn(({ name }: { name: string }) => ({
    list: async () => {
      if (broken.has(name)) throw new Error(broken.get(name));
      return { blobs: [...stores[name].keys()].map((key) => ({ key })) };
    },
    getWithMetadata: async (key: string, options: { type: string }) => {
      const id = `${name}/${key}`;
      if (broken.has(id)) throw new Error(broken.get(id));
      if (gone.has(id)) return null;
      const { bytes, metadata = {} } = stores[name].get(key) as Blob;
      if (options.type !== 'arrayBuffer') throw new Error('Read as bytes');
      return { data: new Uint8Array(bytes).buffer, metadata };
    },
  }));

  return { stores, broken, gone, getStore };
});

vi.mock('@netlify/blobs', () => ({ getStore: fake.getStore }));

import { backup } from '../../scripts/backup-content.mjs';

const SCRIPT = resolve(__dirname, '../../scripts/backup-content.mjs');
const TOKEN = 'nfp_test-token-value';
const ENV = { NETLIFY_SITE_ID: 'site-1', NETLIFY_AUTH_TOKEN: TOKEN };
const TODAY = new Date(2026, 11, 22, 23, 30);
// A JPEG start, then bytes that any text handling would change.
const PHOTO = new Uint8Array([0xff, 0xd8, 0xff, 0x00, 0x80, 0x0d, 0x0a, 0xfe]);

const text = (value: string) => new TextEncoder().encode(value);

let scratch: string;
let root: string;
let output: string[];

const run = (env: Record<string, string> = ENV) =>
  backup({
    env,
    root,
    today: TODAY,
    log: (line: string) => output.push(line),
    complain: (line: string) => output.push(line),
  });

const file = (...path: string[]) => readFileSync(join(root, ...path));
const manifest = (folder = '2026-12-22') =>
  JSON.parse(file(folder, 'manifest.json').toString());
const put = (store: string, key: string, bytes: Uint8Array = text('{}')) =>
  fake.stores[store].set(key, { bytes });

beforeEach(() => {
  scratch = mkdtempSync(join(tmpdir(), 'backup-content-'));
  root = join(scratch, 'backups');
  output = [];
  fake.stores.posts = new Map();
  fake.stores.media = new Map();
  fake.stores['site-content-settings'] = new Map();
  fake.broken.clear();
  fake.gone.clear();
  fake.getStore.mockClear();
});

afterEach(() => rmSync(scratch, { recursive: true, force: true }));

describe('backup-content', () => {
  it('copies every key of every store, byte for byte', async () => {
    const at = '2026-01-05T12:00:00.000Z';
    put('posts', 'post/wp-1', text('{"id":"wp-1","title":"Café"}'));
    put('posts', `version/wp-1/${at}`, text('{"title":"Old"}'));
    put('posts', 'index', text('[]'));
    fake.stores.media.set('abc123', {
      bytes: PHOTO,
      metadata: { from: 'phone' },
    });

    put('site-content-settings', 'post-sections', text('{"list":[]}'));

    expect(await run()).toBe(true);

    expect(file('2026-12-22', 'posts', 'post', 'wp-1.json').toString()).toBe(
      '{"id":"wp-1","title":"Café"}'
    );
    expect(
      file('2026-12-22', 'posts', 'version', 'wp-1', `${at}.json`).toString()
    ).toBe('{"title":"Old"}');
    expect(file('2026-12-22', 'posts', 'index.json').toString()).toBe('[]');
    expect([...file('2026-12-22', 'media', 'abc123')]).toEqual([...PHOTO]);

    // Or staging's copy and production's cannot be told apart.
    expect(manifest().siteID).toBe('site-1');
    expect(manifest().complete).toBe(true);
    expect(manifest().failed).toEqual([]);
    expect(manifest().blobs).toHaveLength(5);
    expect(
      file(
        '2026-12-22',
        'site-content-settings',
        'post-sections.json'
      ).toString()
    ).toBe('{"list":[]}');
    expect(manifest().blobs).toContainEqual({
      store: 'media',
      key: 'abc123',
      file: 'media/abc123',
      contentType: 'image/jpeg',
      metadata: { from: 'phone' },
    });
    expect(manifest().blobs).toContainEqual({
      store: 'posts',
      key: 'post/wp-1',
      file: 'posts/post/wp-1.json',
      contentType: 'application/json',
      metadata: {},
    });
    for (const name of ['posts', 'media', 'site-content-settings']) {
      expect(fake.getStore).toHaveBeenCalledWith({
        name,
        siteID: 'site-1',
        token: TOKEN,
      });
    }
  });

  it('never writes over an earlier backup of the same day', async () => {
    put('posts', 'post/a', text('first'));
    await run();
    put('posts', 'post/a', text('second'));
    await run();
    put('posts', 'post/a', text('third'));
    await run();

    expect(readdirSync(root).sort()).toEqual([
      '2026-12-22',
      '2026-12-22-2',
      '2026-12-22-3',
    ]);
    for (const [folder, words] of [
      ['2026-12-22', 'first'],
      ['2026-12-22-2', 'second'],
      ['2026-12-22-3', 'third'],
    ]) {
      expect(file(folder, 'posts', 'post', 'a.json').toString()).toBe(words);
    }
  });

  it.each([
    [{}, ['NETLIFY_SITE_ID', 'NETLIFY_AUTH_TOKEN']],
    [{ NETLIFY_AUTH_TOKEN: TOKEN }, ['NETLIFY_SITE_ID']],
    [{ NETLIFY_SITE_ID: 'site-1' }, ['NETLIFY_AUTH_TOKEN']],
  ])('names the missing variable (%j)', async (env, missing) => {
    expect(await run(env as Record<string, string>)).toBe(false);

    for (const name of missing) expect(output.join('\n')).toContain(name);
    expect(output.join('\n')).not.toContain(TOKEN);
    expect(fake.getStore).not.toHaveBeenCalled();
    expect(existsSync(root)).toBe(false);
  });

  it('fails and names a key it could not read, and copies the rest', async () => {
    put('posts', 'post/a');
    put('posts', 'post/b');
    put('media', 'photo', PHOTO);
    fake.broken.set('posts/post/a', 'Blobs is down');

    expect(await run()).toBe(false);

    expect(output.join('\n')).toContain('post/a');
    expect(output.join('\n')).toContain('Blobs is down');
    expect(existsSync(join(root, '2026-12-22', 'posts/post/b.json'))).toBe(
      true
    );
    expect(existsSync(join(root, '2026-12-22', 'media/photo'))).toBe(true);
    expect(manifest().complete).toBe(false);
    expect(manifest().failed.join()).toContain('post/a');
  });

  it('fails for a key that was listed but could not be found', async () => {
    put('posts', 'post/a');
    fake.gone.add('posts/post/a');

    expect(await run()).toBe(false);
    expect(output.join('\n')).toContain('post/a');
  });

  it('fails and names a key it could not write', async () => {
    // `a` is a file, so `a/b` has nowhere to go.
    put('media', 'a', PHOTO);
    put('media', 'a/b', PHOTO);

    expect(await run()).toBe(false);
    expect(output.join('\n')).toContain('a/b');
    expect(manifest().complete).toBe(false);
  });

  it.each([
    '../../../escaped',
    'post/../../../escaped',
    '/escaped',
    'post//a',
    'post/./a',
    'post\\..\\a',
  ])('writes nothing for the key %j, and says so', async (key) => {
    put('media', key, PHOTO);
    put('media', 'fine', PHOTO);

    expect(await run()).toBe(false);

    expect(output.join('\n')).toContain(JSON.stringify(key));
    expect(readdirSync(scratch)).toEqual(['backups']);
    expect(readdirSync(root)).toEqual(['2026-12-22']);
    expect(readdirSync(join(root, '2026-12-22')).sort()).toEqual([
      'manifest.json',
      'media',
    ]);
    expect(readdirSync(join(root, '2026-12-22', 'media'))).toEqual(['fine']);
  });

  it('fails and names a store it could not list, and copies the other', async () => {
    put('media', 'photo', PHOTO);
    fake.broken.set('posts', '401 Unauthorized');

    expect(await run()).toBe(false);

    expect(output.join('\n')).toContain('posts');
    expect(output.join('\n')).toContain('401 Unauthorized');
    expect(existsSync(join(root, '2026-12-22', 'media/photo'))).toBe(true);
    expect(manifest().complete).toBe(false);
  });

  it('does not report success when there are only settings', async () => {
    put('site-content-settings', 'big-card');

    expect(await run()).toBe(false);
    expect(existsSync(root)).toBe(false);
  });

  it('does not report success when there is nothing at all', async () => {
    // A wrong site ID lists as empty rather than failing.
    expect(await run()).toBe(false);

    expect(output.join('\n')).toContain('NETLIFY_SITE_ID');
    expect(existsSync(root)).toBe(false);
  });

  it('never prints the token, even when an error holds it', async () => {
    put('posts', 'post/a');
    fake.broken.set('posts/post/a', `bad header "Bearer ${TOKEN}"`);
    fake.broken.set('media', `refused ${TOKEN}`);

    await run();

    expect(output.join('\n')).not.toContain(TOKEN);
    expect(file('2026-12-22', 'manifest.json').toString()).not.toContain(TOKEN);
  });

  it('exits non-zero when run without its variables', () => {
    const result = spawnSync(process.execPath, [SCRIPT], {
      env: { PATH: process.env.PATH },
      encoding: 'utf8',
    });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('NETLIFY_SITE_ID');
    expect(result.stderr).toContain('NETLIFY_AUTH_TOKEN');
  });
});
