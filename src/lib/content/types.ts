/** News posts and legal pages as the public pages read them (see `source.ts`). */
import type { PostDoc } from '@/lib/posts/types';
import { htmlToText } from './html';

/**
 * Text as HTML. `typed` is set only when `rendered` had to encode what was
 * typed: it is for the places that escape the text themselves, never for
 * `set:html`.
 */
export interface RenderedText {
  rendered: string;
  typed?: string;
}

/** A field for a place that shows plain text (tab title, meta tag, search). */
export const plainText = (field: RenderedText): string =>
  field.typed ?? htmlToText(field.rendered);

export interface Term {
  name: string;
  slug: string;
}

export interface CountedTerm extends Term {
  count: number;
}

export interface ArticleImage {
  url: string;
  alt: string;
  /** Only for a chosen cover, not for a picture borrowed from the text. */
  size?: { width: number; height: number };
}

export interface Article {
  id: number;
  date: string;
  modified: string;
  slug: string;
  title: RenderedText;
  excerpt: RenderedText;
  /** The words of the post, for the search. */
  content: RenderedText;
  image: ArticleImage | null;
  /** Null when its name says nothing: "El Camino" or "Featured". */
  section: Term | null;
  tags: Term[];
  author: string;
}

/** A post read one at a time, with its text to show. */
export interface FullArticle extends Article {
  doc: PostDoc;
}

export interface ContentPage {
  id: number;
  date: string;
  slug: string;
  title: RenderedText;
  /** HTML: the footer's policy window writes it into the page. */
  content: { rendered: string };
  /** Missing only on the built-in text of `/legal/[slug]`. */
  doc?: PostDoc;
}

/** The label on a card. */
export const sectionName = ({ section }: Pick<Article, 'section'>): string =>
  section?.name ?? 'El Camino';

export interface NewsFilterOptions {
  categories: CountedTerm[];
  tags: CountedTerm[];
  dateRanges: { name: string; value: string; count: number }[];
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function buildFilterOptions(
  posts: Article[],
  categories: CountedTerm[],
  tags: CountedTerm[]
): NewsFilterOptions {
  const dateRanges = [
    { name: 'Past week', value: 'week', days: 7 },
    { name: 'Past month', value: 'month', days: 30 },
    { name: 'Past year', value: 'year', days: 365 },
  ]
    .map(({ name, value, days }) => {
      const since = Date.now() - days * DAY_MS;
      const count = posts.filter((p) => Date.parse(p.date) >= since).length;
      return { name, value, count };
    })
    .filter((range) => range.count > 0);

  return { categories, tags, dateRanges };
}
