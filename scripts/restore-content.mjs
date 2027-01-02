// Puts a backup made by backup-content.mjs on a Netlify site: the same one, to
// get content back, or another one, to start it off (staging to production).
//
//   NETLIFY_SITE_ID=... NETLIFY_AUTH_TOKEN=... \
//     node scripts/restore-content.mjs backups/<date> [--published] \
//     [--skip=slug,slug] [--write]
//
//   --published   leave out drafts, the Trash and earlier versions
//   --skip=a,b    leave out the posts at these addresses
//   --write       do it; without this it only says what it would do
//
// It never replaces anything: whatever the site already has stays as it is.
// Only exit code 0 means that everything wanted is on the site.
import { realpathSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getStore } from '@netlify/blobs';

const VARIABLES = ['NETLIFY_SITE_ID', 'NETLIFY_AUTH_TOKEN'];
const SETTINGS = 'site-content-settings';
// The store also holds keys from the move off WordPress, which nothing reads.
const WANTED_SETTINGS = ['big-card', 'post-sections'];

const parse = (bytes) => JSON.parse(bytes.toString('utf8'));
const isLive = (post) => Boolean(post.published) && !post.trashedAt;

/** The blobs of a complete backup, read whole before anything is written. */
async function readBackup(folder) {
  const root = resolve(folder);
  let manifest;
  try {
    manifest = parse(await readFile(join(root, 'manifest.json')));
  } catch (error) {
    throw new Error(`No readable manifest.json in ${root}: ${error.message}`, {
      cause: error,
    });
  }
  if (!manifest.complete) {
    throw new Error('That backup is not complete. Make another one.');
  }
  const blobs = [];
  for (const { store, key, file, metadata } of manifest.blobs) {
    const path = resolve(root, file);
    if (!path.startsWith(root + sep)) {
      throw new Error(`${file} is outside the backup`);
    }
    blobs.push({ store, key, metadata, bytes: await readFile(path) });
  }
  return blobs;
}

/** What of the backup to copy, and the list of posts that goes with it. */
function choose(blobs, { published, skip }) {
  const records = blobs
    .filter(({ store, key }) => store === 'posts' && key.startsWith('post/'))
    .map((blob) => ({ blob, post: parse(blob.bytes) }));
  const unknown = skip.filter(
    (slug) => !records.some(({ post }) => post.slug === slug)
  );
  if (unknown.length) {
    throw new Error(`Nothing in the backup is at: ${unknown.join(', ')}`);
  }

  const posts = records
    .filter(({ post }) => !skip.includes(post.slug))
    .filter(({ post }) => !published || isLive(post))
    .map(({ blob, post }) => {
      // An unpublished change is a draft too.
      if (!published) return { blob, post };
      const live = { ...post, draft: post.published };
      return { blob: { ...blob, bytes: JSON.stringify(live) }, post: live };
    });
  const ids = new Set(posts.map(({ post }) => post.id));
  const words = posts.map(({ blob }) => blob.bytes.toString());

  const versions = blobs.filter(
    ({ store, key }) =>
      store === 'posts' &&
      key.startsWith('version/') &&
      !published &&
      ids.has(key.split('/')[1])
  );
  const all = [...words, ...versions.map(({ bytes }) => bytes.toString())];
  const whole = !published && !skip.length;
  const media = blobs.filter(
    ({ store, key }) =>
      store === 'media' && (whole || all.some((text) => text.includes(key)))
  );
  const settings = blobs.filter(({ store, key, bytes }) => {
    if (store !== SETTINGS || !WANTED_SETTINGS.includes(key)) return false;
    // A pick of a post that is not coming along would leave no big card.
    return key !== 'big-card' || ids.has(parse(bytes)?.id);
  });
  const index = blobs.find(
    ({ store, key }) => store === 'posts' && key === 'index'
  );
  return {
    posts,
    // Photos first: a post must never be there without its pictures.
    before: [...media, ...versions],
    settings,
    listed: (index ? parse(index.bytes) : []).filter(({ id }) => ids.has(id)),
  };
}

/**
 * True only if everything wanted is on the site, or (a dry run) could be.
 * @param {{ folder: string, published?: boolean, skip?: string[], write?: boolean,
 *   env?: Record<string, string | undefined>, open?: typeof getStore,
 *   log?: (line: string) => void, complain?: (line: string) => void }} options
 */
export async function restore({
  folder,
  published = false,
  skip = [],
  write = false,
  env = process.env,
  open = getStore,
  log = console.log,
  complain = console.error,
}) {
  const missing = VARIABLES.filter((name) => !env[name]?.trim());
  if (missing.length) {
    complain(`Missing ${missing.join(' and ')}. Nothing was copied.`);
    return false;
  }
  const siteID = env.NETLIFY_SITE_ID.trim();
  const token = env.NETLIFY_AUTH_TOKEN.trim();
  // An error can quote a request header, which holds the token.
  const say = (error) => error.message.replaceAll(token, '[token]');

  const stores = {};
  let chosen;
  let existing;
  try {
    chosen = choose(await readBackup(folder), { published, skip });
    for (const name of ['posts', 'media', SETTINGS]) {
      stores[name] = open({ name, siteID, token });
    }
    const { blobs } = await stores.posts.list({ prefix: 'post/' });
    existing = (
      await Promise.all(
        blobs.map(({ key }) => stores.posts.get(key, { type: 'json' }))
      )
    ).filter(Boolean);
  } catch (error) {
    complain(`${say(error)}\nNothing was copied.`);
    return false;
  }

  const has = new Set(existing.map(({ id }) => id));
  const clashes = chosen.posts.filter(({ post }) =>
    existing.some(
      (other) =>
        other.id !== post.id &&
        other.kind === post.kind &&
        post.slug &&
        other.slug === post.slug
    )
  );
  if (clashes.length) {
    complain(
      `The site has another post at: ${clashes.map(({ post }) => post.slug).join(', ')}. Leave it out with --skip. Nothing was copied.`
    );
    return false;
  }

  log(`To site ${siteID}:`);
  for (const { post } of chosen.posts) {
    const notes = [
      post.kind,
      // What --skip takes.
      ...(post.slug ? [post.slug] : []),
      ...(isLive(post) ? [] : ['not on the site']),
      ...(has.has(post.id) ? ['already there, left as it is'] : []),
      // A catalog's ids are its own: the sandbox's mean nothing to the real one.
      ...(JSON.stringify(post.draft).includes('"type":"products"')
        ? ['has Products: pick them again if this site has another catalog']
        : []),
    ];
    log(`  ${post.draft.title || 'Untitled'} (${notes.join('; ')})`);
  }
  const photos = chosen.before.filter(({ store }) => store === 'media').length;
  log(
    `${chosen.posts.length} posts and pages, ${photos} photos, settings: ${chosen.settings.map(({ key }) => key).join(', ') || 'none'}.`
  );
  if (!write) {
    log('Nothing was copied. Add --write to copy.');
    return true;
  }

  let failed = 0;
  let kept = 0;
  const put = async ({ store, key, bytes, metadata }) => {
    try {
      const body = new Uint8Array(Buffer.from(bytes)).buffer;
      const result = await stores[store].set(key, body, {
        metadata,
        onlyIfNew: true,
      });
      if (!result.modified) {
        kept++;
        return false;
      }
      // The client calls any answer but "already there" a success. Only a real
      // one has an etag.
      if (!result.etag) throw new Error('the site did not confirm it');
      return true;
    } catch (error) {
      failed++;
      complain(`FAILED ${store} ${JSON.stringify(key)}: ${say(error)}`);
      return false;
    }
  };

  for (const blob of chosen.before) await put(blob);
  if (!failed) {
    for (const { blob } of chosen.posts) await put(blob);
    for (const blob of chosen.settings) await put(blob);
  }
  if (!failed) {
    try {
      await addToIndex(stores.posts, chosen.listed, has);
    } catch (error) {
      failed++;
      complain(`FAILED the list of posts: ${say(error)}`);
    }
  }
  if (failed) {
    complain(`NOT COMPLETE: ${failed} failed. Running it again is safe.`);
    return false;
  }
  log(`Copied. ${kept} were already there and were left as they are.`);
  return true;
}

/**
 * List what was copied. A post the site had before keeps its own entry, or none
 * if it is not on the site. The site rebuilds this list at the next publish.
 */
async function addToIndex(posts, listed, has) {
  const now = (await posts.get('index', { type: 'json' })) ?? [];
  const known = new Set(now.map(({ id }) => id));
  const added = listed.filter(({ id }) => !has.has(id) && !known.has(id));
  // Two runs: the first stopped after the posts and before this list.
  const lost = listed.filter(({ id }) => has.has(id) && !known.has(id));
  for (const entry of lost) {
    const post = await posts.get(`post/${entry.id}`, { type: 'json' });
    const at = post?.modifiedAt ?? post?.publishedAt;
    if (post && isLive(post) && at === entry.updatedAt) {
      added.push(entry);
    }
  }
  if (!added.length) return;
  const next = [...now, ...added].sort((a, b) =>
    b.publishedAt.localeCompare(a.publishedAt)
  );
  await posts.setJSON('index', next);
  const saved = (await posts.get('index', { type: 'json' })) ?? [];
  const there = new Set(saved.map(({ id }) => id));
  if (!next.every(({ id }) => there.has(id))) {
    throw new Error('the site does not show it yet; run this again');
  }
}

/** Null when an argument is not understood: a typo must not be ignored. */
export function readArguments(args) {
  const options = { folder: '', published: false, skip: [], write: false };
  for (const arg of args) {
    if (arg === '--published') options.published = true;
    else if (arg === '--write') options.write = true;
    else if (arg.startsWith('--skip=')) {
      options.skip = arg.slice('--skip='.length).split(',').filter(Boolean);
    } else if (arg.startsWith('-') || options.folder) return null;
    else options.folder = arg;
  }
  return options.folder ? options : null;
}

// Real paths: through a link, a plain comparison would do nothing and exit 0.
if (
  process.argv[1] &&
  realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const options = readArguments(process.argv.slice(2));
  if (!options) {
    console.error(
      'Usage: node scripts/restore-content.mjs backups/<date> [--published] [--skip=slug,slug] [--write]'
    );
  }
  process.exitCode = options && (await restore(options)) ? 0 : 1;
}
