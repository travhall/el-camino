/**
 * Where the public pages get news and legal text: WordPress, or our own post
 * store. The names and shapes are those of `lib/wordpress/api`.
 *
 * As there, `getLegalPages` never rejects. Unlike there, a post store that
 * fails, or does not answer, rejects with `ContentUnavailable` instead of
 * reading as "no posts".
 */
import { getStore } from '@netlify/blobs';
import { readStored, settle } from '@/lib/posts/bigCard';
import { docHtml } from '@/lib/posts/html';
import {
  ContentUnavailable,
  getPost as getRecord,
  readIndex,
} from '@/lib/posts/store';
import type { IndexEntry } from '@/lib/posts/store';
import {
  DEFAULT_SECTIONS,
  sectionOf,
  type Sections,
} from '@/lib/posts/sections';
import { getSections, readSections } from '@/lib/posts/sectionStore';
import type { PostDoc } from '@/lib/posts/types';
import * as wordpress from '@/lib/wordpress/api';
import {
  extractEmbeddedData,
  type RenderedText,
  type WordPressEmbedded,
  type WordPressPage,
  type WordPressPost,
  type WordPressTerm,
} from '@/lib/wordpress/types';

export { isFeaturedPost } from '@/lib/wordpress/api';

export type NewsSource = 'wordpress' | 'admin';

const SETTING = 'news-source';
// The Blobs client retries errors for about 25 seconds. That is too long for a
// read that every uncached page waits on, and longer than a function may take
// to answer for a page's own posts.
const QUICK_LIMIT_MS = 2000;
const READ_LIMIT_MS = 8000;
export const LEGAL_SLUGS = [
  'privacy-policy',
  'return-policy',
  'shipping-policy',
  'terms-and-conditions',
];

const settings = () =>
  getStore({ name: 'site-content-settings', consistency: 'strong' });

async function withTimeLimit<T>(
  run: Promise<T>,
  ms: number,
  late: () => Error
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(late()), ms);
  });
  try {
    return await Promise.race([run, timedOut]);
  } finally {
    clearTimeout(timer);
  }
}

const quickly = <T>(run: Promise<T>) =>
  withTimeLimit(run, QUICK_LIMIT_MS, () => new Error('Timed out'));

/** For the posts and pages a page is about: too slow is unavailable. */
const inTime = <T>(run: Promise<T>) =>
  withTimeLimit(
    run,
    READ_LIMIT_MS,
    () => new ContentUnavailable('The posts took too long to read')
  );

// What this instance last read, so that a failed read does not switch the site
// back to WordPress.
let lastRead: NewsSource = 'wordpress';
let everRead = false;
let reading: Promise<NewsSource> | null = null;

async function readNewsSource(): Promise<NewsSource> {
  try {
    const value = await quickly(settings().get(SETTING, { type: 'json' }));
    lastRead = value === 'admin' ? 'admin' : 'wordpress';
    everRead = true;
  } catch (error) {
    console.error('[content] Could not read the news source:', error);
  }
  return lastRead;
}

/**
 * Read every time, so a switch shows at once. Callers that ask while a read is
 * under way (the page, its footer) share it.
 */
export function getNewsSource(): Promise<NewsSource> {
  reading ??= readNewsSource().finally(() => {
    reading = null;
  });
  return reading;
}

export async function setNewsSource(source: NewsSource): Promise<void> {
  await settings().setJSON(SETTING, source);
}

const isAdmin = async () => (await getNewsSource()) === 'admin';

/**
 * Typed plain text, for the fields the pages write out as HTML: every `&` and
 * `<` is encoded, and the `=` of ` on…=`, which `stripUnsafeHtml` would delete.
 * Some fields are also shown as plain text (browser tab, footer link, search),
 * where an entity would show as written: those places read `typed`, through
 * `plainText`.
 */
const asHtml = (text: string) =>
  text
    .replace(/&/g, '&amp;')
    .replace(/(\son[a-z]+\s*)=/gi, '$1&#61;')
    .replace(/</g, '&lt;');

/** A field as HTML, keeping the typed text where the two differ. */
function field(text: string): RenderedText {
  const rendered = asHtml(text);
  return rendered === text ? { rendered } : { rendered, typed: text };
}

/** The WordPress number of an imported post, else a hash of our id (FNV-1a). */
function numericId(id: string): number {
  const imported = /^wp-(\d+)$/.exec(id);
  if (imported) return Number(imported[1]);
  let hash = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    hash = Math.imul(hash ^ id.charCodeAt(i), 0x01000193);
  }
  return hash >>> 1 || 1;
}

function media({
  thumbUrl,
  title,
  cover,
}: IndexEntry): Pick<WordPressEmbedded, 'wp:featuredmedia'> {
  if (!thumbUrl) return {};
  return {
    'wp:featuredmedia': [
      {
        source_url: thumbUrl,
        alt_text: title,
        ...(cover && {
          media_details: { width: cover.width, height: cover.height },
        }),
      },
    ],
  };
}

function terms(entry: IndexEntry, sections: Sections): WordPressTerm[] {
  const section = sectionOf(sections, entry.section);
  const category = (slug: string, name: string) => ({
    name,
    slug,
    taxonomy: 'category',
  });
  const tag = (slug: string, name: string) => ({
    name,
    slug,
    taxonomy: 'post_tag',
  });
  return [
    category(section.slug, section.name),
    ...(entry.featured ? [category('featured', 'Featured')] : []),
    ...entry.tags
      .filter((t) => !(entry.event && t.slug === 'event'))
      .map((t) => tag(t.slug, t.name)),
    ...(entry.event ? [tag('event', 'Event')] : []),
  ];
}

const author = ({ author: name }: IndexEntry) => ({
  name,
  avatar_urls: {},
  description: '',
  url: '',
});

export function toWordPressPost(
  entry: IndexEntry,
  doc?: PostDoc,
  sections: Sections = DEFAULT_SECTIONS
): WordPressPost {
  return {
    id: numericId(entry.id),
    date: entry.publishedAt,
    modified: entry.updatedAt,
    slug: entry.slug,
    title: field(entry.title),
    excerpt: field(entry.summary),
    content: field(entry.text),
    ...(doc && { doc }),
    _embedded: {
      ...media(entry),
      'wp:term': [terms(entry, sections)],
      author: [author(entry)],
    },
  };
}

function toWordPressPage(entry: IndexEntry, doc: PostDoc): WordPressPage {
  return {
    id: numericId(entry.id),
    date: entry.publishedAt,
    slug: entry.slug,
    title: field(entry.title),
    // HTML, not text: the footer's policy window writes it into the page.
    content: { rendered: docHtml(doc) },
    doc,
    _embedded: { ...media(entry), author: [author(entry)] },
  };
}

/** Published entries of one kind, newest first. */
async function entries(kind: IndexEntry['kind']): Promise<IndexEntry[]> {
  return (await readIndex()).filter((entry) => entry.kind === kind);
}

/** The published document, or null if the index is behind the record. */
async function publishedDoc(id: string): Promise<PostDoc | null> {
  const found = await getRecord(id);
  if (!found || found.post.trashedAt) return null;
  return found.post.published?.doc ?? null;
}

/** Their names now. Never rejects, and never holds a page up for long. */
const sectionsNow = () => getSections(quickly(readSections()));

async function adminPosts(): Promise<WordPressPost[]> {
  const [posts, sections] = await Promise.all([
    inTime(entries('post')),
    sectionsNow(),
  ]);
  return posts.map((entry) => toWordPressPost(entry, undefined, sections));
}

async function adminPost(slug: string): Promise<WordPressPost | null> {
  const entry = (await entries('post')).find((one) => one.slug === slug);
  if (!entry) return null;
  const [doc, sections] = await Promise.all([
    publishedDoc(entry.id),
    sectionsNow(),
  ]);
  return doc && toWordPressPost(entry, doc, sections);
}

/** The index has no documents, so each page wanted costs one more read. */
async function adminPages(
  wanted: (entry: IndexEntry) => boolean = () => true
): Promise<WordPressPage[]> {
  const pages = await Promise.all(
    (await entries('page')).filter(wanted).map(async (entry) => {
      const doc = await publishedDoc(entry.id);
      return doc && toWordPressPage(entry, doc);
    })
  );
  return pages.filter((page) => page !== null);
}

/** Each term once, with its number of uses, most used first. */
function countTerms(used: WordPressTerm[]) {
  const counts = new Map<
    string,
    { name: string; slug: string; count: number }
  >();
  for (const { name, slug } of used) {
    const found = counts.get(slug);
    if (found) found.count++;
    else counts.set(slug, { name, slug, count: 1 });
  }
  return [...counts.values()].sort((a, b) => b.count - a.count);
}

export async function getPosts(): Promise<WordPressPost[]> {
  return (await isAdmin()) ? adminPosts() : wordpress.getPosts();
}

export async function getPost(slug: string): Promise<WordPressPost | null> {
  if (!slug) return null;
  if (await isAdmin()) return inTime(adminPost(slug));

  const post = await wordpress.getPost(slug);
  // Never having read the setting, this may be a post that only we have.
  if (!post && !everRead) {
    throw new ContentUnavailable('The news source could not be read');
  }
  return post;
}

export async function getNewsPagePosts(): ReturnType<
  typeof wordpress.getNewsPagePosts
> {
  if (!(await isAdmin())) return wordpress.getNewsPagePosts();

  const [found, stored, sections] = await Promise.all([
    inTime(entries('post')),
    // Without the choice there are still the posts, newest first.
    quickly(readStored()).catch((error) => {
      console.error('[content] Could not read the big card:', error);
      return { id: null, next: null };
    }),
    sectionsNow(),
  ]);
  const { id } = settle(stored, found);
  const allPosts = found.map((entry) =>
    toWordPressPost(entry, undefined, sections)
  );
  const featuredPost = allPosts[found.findIndex((e) => e.id === id)] ?? null;
  const regularPosts = allPosts.filter((post) => post !== featuredPost);
  return { featuredPost, regularPosts, allPosts };
}

export async function getPostsByTag(tagSlug: string): Promise<WordPressPost[]> {
  if (!(await isAdmin())) return wordpress.getPostsByTag(tagSlug);

  return (await adminPosts()).filter((post) =>
    extractEmbeddedData(post).tags.some((tag) => tag.slug === tagSlug)
  );
}

export async function getAllTags(): ReturnType<typeof wordpress.getAllTags> {
  if (!(await isAdmin())) return wordpress.getAllTags();

  return countTerms(
    (await adminPosts()).flatMap((post) => extractEmbeddedData(post).tags)
  );
}

export async function getAllCategories(): ReturnType<
  typeof wordpress.getAllCategories
> {
  if (!(await isAdmin())) return wordpress.getAllCategories();

  // The primary category, which is the section: never "featured".
  return countTerms(
    (await adminPosts()).flatMap(
      (post) => extractEmbeddedData(post).category ?? []
    )
  );
}

export async function getPages(): Promise<WordPressPage[]> {
  return (await isAdmin()) ? inTime(adminPages()) : wordpress.getPages();
}

export async function getLegalPages(): Promise<WordPressPage[]> {
  if (!(await isAdmin())) return wordpress.getLegalPages();

  try {
    return await quickly(
      adminPages((entry) => LEGAL_SLUGS.includes(entry.slug))
    );
  } catch (error) {
    console.error('[content] Could not read the legal pages:', error);
    return [];
  }
}
