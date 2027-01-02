/**
 * Where the public pages get news and legal text: our own post store.
 *
 * `getLegalPages` never rejects. The others reject with `ContentUnavailable`
 * when the store fails or does not answer, so that it never reads as "no posts".
 */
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
import type {
  Article,
  ArticleImage,
  ContentPage,
  CountedTerm,
  FullArticle,
  RenderedText,
  Term,
} from './types';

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

/** The number in the id of a post that came from WordPress, else a hash (FNV-1a). */
function numericId(id: string): number {
  const imported = /^wp-(\d+)$/.exec(id);
  if (imported) return Number(imported[1]);
  let hash = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    hash = Math.imul(hash ^ id.charCodeAt(i), 0x01000193);
  }
  return hash >>> 1 || 1;
}

const image = ({ thumbUrl, title, cover }: IndexEntry): ArticleImage | null =>
  thumbUrl
    ? {
        url: thumbUrl,
        alt: title,
        ...(cover && { size: { width: cover.width, height: cover.height } }),
      }
    : null;

/** By name: any section can be given these names, or lose them. */
function shownSection(entry: IndexEntry, sections: Sections): Term | null {
  const { slug, name } = sectionOf(sections, entry.section);
  const silent = ['featured', 'el camino'].includes(name.toLowerCase());
  return silent ? null : { slug, name };
}

const tags = (entry: IndexEntry): Term[] => [
  ...entry.tags
    .filter((tag) => !(entry.event && tag.slug === 'event'))
    .map(({ slug, name }) => ({ slug, name })),
  ...(entry.event ? [{ slug: 'event', name: 'Event' }] : []),
];

export const toArticle = (
  entry: IndexEntry,
  sections: Sections = DEFAULT_SECTIONS
): Article => ({
  id: numericId(entry.id),
  date: entry.publishedAt,
  modified: entry.updatedAt,
  slug: entry.slug,
  title: field(entry.title),
  excerpt: field(entry.summary),
  content: field(entry.text),
  image: image(entry),
  section: shownSection(entry, sections),
  tags: tags(entry),
  author: entry.author,
});

const toPage = (entry: IndexEntry, doc: PostDoc): ContentPage => ({
  id: numericId(entry.id),
  date: entry.publishedAt,
  slug: entry.slug,
  title: field(entry.title),
  content: { rendered: docHtml(doc) },
  doc,
});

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

async function findPost(slug: string): Promise<FullArticle | null> {
  const entry = (await entries('post')).find((one) => one.slug === slug);
  if (!entry) return null;
  const [doc, sections] = await Promise.all([
    publishedDoc(entry.id),
    sectionsNow(),
  ]);
  return doc && { ...toArticle(entry, sections), doc };
}

/** The index has no documents, so each page wanted costs one more read. */
async function readPages(
  wanted: (entry: IndexEntry) => boolean = () => true
): Promise<ContentPage[]> {
  const pages = await Promise.all(
    (await entries('page')).filter(wanted).map(async (entry) => {
      const doc = await publishedDoc(entry.id);
      return doc && toPage(entry, doc);
    })
  );
  return pages.filter((page) => page !== null);
}

/** Each term once, with its number of uses, most used first. */
function countTerms(used: Term[]): CountedTerm[] {
  const counts = new Map<string, CountedTerm>();
  for (const { name, slug } of used) {
    const found = counts.get(slug);
    if (found) found.count++;
    else counts.set(slug, { name, slug, count: 1 });
  }
  return [...counts.values()].sort((a, b) => b.count - a.count);
}

export async function getPosts(): Promise<Article[]> {
  const [posts, sections] = await Promise.all([
    inTime(entries('post')),
    sectionsNow(),
  ]);
  return posts.map((entry) => toArticle(entry, sections));
}

export async function getPost(slug: string): Promise<FullArticle | null> {
  return slug ? inTime(findPost(slug)) : null;
}

export async function getNewsPagePosts(): Promise<{
  featuredPost: Article | null;
  regularPosts: Article[];
  allPosts: Article[];
}> {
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
  const allPosts = found.map((entry) => toArticle(entry, sections));
  const featuredPost = allPosts[found.findIndex((e) => e.id === id)] ?? null;
  const regularPosts = allPosts.filter((post) => post !== featuredPost);
  return { featuredPost, regularPosts, allPosts };
}

export async function getPostsByTag(tagSlug: string): Promise<Article[]> {
  return (await getPosts()).filter((post) =>
    post.tags.some((tag) => tag.slug === tagSlug)
  );
}

export async function getAllTags(): Promise<CountedTerm[]> {
  return countTerms((await getPosts()).flatMap((post) => post.tags));
}

/** The sections in use. */
export async function getAllCategories(): Promise<CountedTerm[]> {
  return countTerms((await getPosts()).flatMap((post) => post.section ?? []));
}

export async function getPages(): Promise<ContentPage[]> {
  return inTime(readPages());
}

export async function getLegalPages(): Promise<ContentPage[]> {
  try {
    return await quickly(
      readPages((entry) => LEGAL_SLUGS.includes(entry.slug))
    );
  } catch (error) {
    console.error('[content] Could not read the legal pages:', error);
    return [];
  }
}
