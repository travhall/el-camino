// Copies the posts, photos and post settings of one Netlify site into
// backups/<date>/. `restore-content.mjs` puts a copy back, or on another site.
//
//   NETLIFY_SITE_ID=... NETLIFY_AUTH_TOKEN=... node scripts/backup-content.mjs
//
// Each file holds a blob's bytes unchanged; manifest.json maps the files back to
// their store, key and metadata, for a restore. Only exit code 0 means that
// every key was copied.
import { realpathSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getStore } from '@netlify/blobs';

// The settings are the list of sections and the big card on home.
const STORES = [
  { name: 'posts', extension: '.json' },
  { name: 'media', extension: '' },
  { name: 'site-content-settings', extension: '.json' },
];
const VARIABLES = ['NETLIFY_SITE_ID', 'NETLIFY_AUTH_TOKEN'];
const BACKUPS = join(dirname(fileURLToPath(import.meta.url)), '..', 'backups');

/** For a person reading the manifest: the site reads it from the bytes. */
function contentType(store, bytes) {
  if (store !== 'media') return 'application/json';
  if (bytes[0] === 0xff) return 'image/jpeg';
  if (bytes[0] === 0x89) return 'image/png';
  if (bytes.subarray(8, 12).toString() === 'WEBP') return 'image/webp';
  return 'application/octet-stream';
}

/** A key that names its own folder, or `..`, could write anywhere. */
const safe = (key) =>
  !key.includes('\\') &&
  key.split('/').every((part) => part && part !== '.' && part !== '..');

/** `<date>`, else `<date>-2`, `-3`, …: an earlier backup is never touched. */
async function newFolder(root, today) {
  // The local date: en-CA writes it as YYYY-MM-DD.
  const date = today.toLocaleDateString('en-CA');
  await mkdir(root, { recursive: true });
  for (let n = 1; ; n++) {
    const folder = join(root, n === 1 ? date : `${date}-${n}`);
    try {
      await mkdir(folder);
      return folder;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
  }
}

/** True only if every key of every store was read and written. */
export async function backup({
  env = process.env,
  root = BACKUPS,
  today = new Date(),
  log = console.log,
  complain = console.error,
} = {}) {
  const missing = VARIABLES.filter((name) => !env[name]?.trim());
  if (missing.length) {
    complain(`Missing ${missing.join(' and ')}. Nothing was backed up.`);
    return false;
  }
  const siteID = env.NETLIFY_SITE_ID.trim();
  const token = env.NETLIFY_AUTH_TOKEN.trim();

  const failed = [];
  const fail = (what, error) => {
    // An error can quote a request header, which holds the token.
    const line = `${what}: ${error.message}`.replaceAll(token, '[token]');
    failed.push(line);
    complain(`FAILED ${line}`);
  };

  const listed = [];
  for (const { name, extension } of STORES) {
    try {
      const store = getStore({ name, siteID, token });
      const { blobs } = await store.list();
      listed.push({ name, extension, store, keys: blobs.map((b) => b.key) });
    } catch (error) {
      fail(`could not list the ${name} store`, error);
    }
  }
  // Settings alone are no backup.
  if (
    !listed.some((s) => s.name !== 'site-content-settings' && s.keys.length)
  ) {
    complain(
      failed.length
        ? 'Nothing was backed up.'
        : 'There are no posts or photos. Check NETLIFY_SITE_ID. Nothing was backed up.'
    );
    return false;
  }

  const folder = await newFolder(root, today);
  const copied = [];
  for (const { name, extension, store, keys } of listed) {
    let count = 0;
    for (const key of keys) {
      try {
        if (!safe(key)) throw new Error('not a safe file name');
        const found = await store.getWithMetadata(key, { type: 'arrayBuffer' });
        if (!found) throw new Error('listed, but not there to read');
        const bytes = Buffer.from(found.data);
        const file = `${name}/${key}${extension}`;
        await mkdir(dirname(join(folder, file)), { recursive: true });
        // `wx`: two keys must not end in one file (as `A` and `a` do on a Mac).
        await writeFile(join(folder, file), bytes, { flag: 'wx' });
        copied.push({
          store: name,
          key,
          file,
          contentType: contentType(name, bytes),
          metadata: found.metadata,
        });
        count++;
      } catch (error) {
        fail(`${name} ${JSON.stringify(key)}`, error);
      }
    }
    log(`${name}: copied ${count} of ${keys.length}`);
  }

  const complete = failed.length === 0;
  await writeFile(
    join(folder, 'manifest.json'),
    JSON.stringify({ siteID, complete, blobs: copied, failed }, null, 2)
  );
  if (complete) log(`Backed up to ${folder}`);
  else complain(`INCOMPLETE backup in ${folder}: ${failed.length} failed.`);
  return complete;
}

// Real paths: through a link, a plain comparison would do nothing and exit 0.
if (
  process.argv[1] &&
  realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  process.exitCode = (await backup()) ? 0 : 1;
}
