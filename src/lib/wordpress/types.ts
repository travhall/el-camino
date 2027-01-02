// src/lib/wordpress/types.ts
import type { PostDoc } from '@/lib/posts/types';
import { htmlToText } from './content-utils';

// Raw shapes returned by the WordPress.com REST API (v1.1), before
// processPost/processPage normalize them into WordPressPost/WordPressPage.
// WordPress.com (unlike self-hosted wp-json) returns categories/tags as an
// object keyed by name rather than an array, and title/excerpt/content as
// plain strings rather than { rendered }.
export interface WordPressComRawTerm {
  name?: string;
  slug?: string;
  description?: string;
}

export interface WordPressComRawAuthor {
  name?: string;
  login?: string;
  avatar_URL?: string;
  description?: string;
  URL?: string;
}

export interface WordPressComRawPost {
  ID?: number;
  date?: string;
  modified?: string;
  slug?: string;
  title?: string;
  excerpt?: string;
  content?: string;
  featured_image?: string;
  author?: WordPressComRawAuthor;
  categories?: Record<string, WordPressComRawTerm>;
  tags?: Record<string, WordPressComRawTerm>;
}

export interface WordPressComRawPage {
  ID?: number;
  date?: string;
  slug?: string;
  title?: string;
  content?: string;
  featured_image?: string;
  author?: WordPressComRawAuthor;
}

export interface WordPressComPostsResponse {
  posts?: WordPressComRawPost[];
}

/**
 * HTML, as WordPress names it. `typed` is set only by our own store, when
 * `rendered` had to encode what was typed: it is for the places that escape the
 * text themselves, never for `set:html`.
 */
export interface RenderedText {
  rendered: string;
  typed?: string;
}

/** A field for a place that shows plain text (tab title, meta tag, search). */
export const plainText = (field: RenderedText): string =>
  field.typed ?? htmlToText(field.rendered);

export interface WordPressPost {
  id: number;
  date: string;
  modified: string;
  slug: string;
  title: RenderedText;
  excerpt: RenderedText;
  content: RenderedText;
  /** Set on posts read one at a time from our own store. */
  doc?: PostDoc;
  _embedded?: WordPressEmbedded;
}

export interface WordPressPage {
  id: number;
  date: string;
  slug: string;
  title: RenderedText;
  content: {
    rendered: string;
  };
  /** Set on pages from our own store. */
  doc?: PostDoc;
  _embedded?: WordPressEmbedded;
}

export interface WordPressEmbedded {
  'wp:featuredmedia'?: [WordPressFeaturedMedia];
  'wp:term'?: [WordPressTerm[]]; // FIXED: Array containing one array of terms
  author?: [WordPressAuthor];
}

export interface WordPressFeaturedMedia {
  source_url: string;
  alt_text?: string;
  caption?: { rendered: string };
  media_details?: {
    width: number;
    height: number;
    sizes?: {
      [key: string]: {
        source_url: string;
        width: number;
        height: number;
      };
    };
  };
}

export interface WordPressTerm {
  name: string;
  slug: string;
  taxonomy: string;
  description?: string;
}

export interface WordPressAuthor {
  name: string;
  avatar_urls: {
    '24'?: string;
    '48'?: string;
    '96'?: string;
  };
  description?: string;
  url?: string;
}

// Enhanced data extraction with error boundaries
export interface ExtractedWordPressData {
  category: WordPressTerm | null;
  categories: WordPressTerm[]; // NEW: All categories for this post
  featuredMedia: WordPressFeaturedMedia | null;
  author: WordPressAuthor | null;
  tags: WordPressTerm[]; // Add tags array
}

export interface WordPressFallbackContent {
  title: string;
  excerpt: string;
  imageAlt: string;
}

export interface OptimizedWordPressImages {
  main: string;
  srcSet: string;
  avatar?: string;
}

export interface ProcessedWordPressPost {
  post: WordPressPost;
  embeddedData: ExtractedWordPressData;
  fallbackContent: WordPressFallbackContent;
  optimizedImages?: OptimizedWordPressImages;
  structuredData: ArticleStructuredData;
}

export interface ArticleStructuredData {
  '@context': 'https://schema.org';
  '@type': 'Article';
  headline: string;
  image?: string;
  author: {
    '@type': 'Person';
    name: string;
  };
  publisher: {
    '@type': 'Organization';
    name: string;
    logo: {
      '@type': 'ImageObject';
      url: string;
    };
  };
  datePublished: string;
  dateModified?: string;
  articleSection?: string;
  description: string;
  wordCount?: number;
  keywords?: string[]; // Add keywords for SEO
}

export function isValidWordPressPage(page: unknown): page is WordPressPage {
  const p = page as Partial<WordPressPage> | null | undefined;
  return !!(
    p &&
    typeof p.id === 'number' &&
    typeof p.slug === 'string' &&
    p.title?.rendered &&
    p.content?.rendered !== undefined
  );
}

/**
 * Get the primary category for display, skipping "Featured" and default "El Camino"
 * Returns null if only default/featured categories exist (triggers "El Camino" fallback)
 */
export function getPrimaryCategory(
  categories: WordPressTerm[]
): WordPressTerm | null {
  if (!categories || categories.length === 0) {
    return null;
  }

  // Find first category that isn't Featured or the default El Camino
  const displayCategory = categories.find((cat) => {
    const slug = cat.slug.toLowerCase();
    // By name: our own section with this slug can be given another name
    const name = cat.name.toLowerCase();
    return slug !== 'featured' && name !== 'featured' && name !== 'el camino';
  });

  // Return the category or null (null triggers "El Camino" fallback)
  return displayCategory || null;
}

/**
 * Enhanced data extraction with better category handling - UPDATED to include all categories and tags
 */
export function extractEmbeddedData(
  post: WordPressPost
): ExtractedWordPressData {
  if (!post._embedded) {
    return {
      category: null,
      categories: [],
      featuredMedia: null,
      author: null,
      tags: [],
    };
  }

  try {
    // Extract all terms
    const allTerms = post._embedded['wp:term']?.[0] || [];

    // Separate categories and tags
    const categories = allTerms.filter((term) => term.taxonomy === 'category');
    const tags = allTerms.filter((term) => term.taxonomy === 'post_tag');

    // Get primary category (prefer non-Featured categories)
    const primaryCategory = getPrimaryCategory(categories);

    return {
      category: primaryCategory,
      categories: categories,
      featuredMedia: post._embedded['wp:featuredmedia']?.[0] || null,
      author: post._embedded.author?.[0] || null,
      tags: tags,
    };
  } catch (error) {
    console.warn('Error extracting embedded data:', error);
    return {
      category: null,
      categories: [],
      featuredMedia: null,
      author: null,
      tags: [],
    };
  }
}

/**
 * Check if post has "Featured" category
 */
export function isFeaturedPost(post: WordPressPost): boolean {
  const embeddedData = extractEmbeddedData(post);
  return embeddedData.categories.some(
    (cat) => cat.name.toLowerCase() === 'featured'
  );
}

/**
 * Get display-friendly category name with fallback to "El Camino"
 * Returns "El Camino" if no category exists or only "Featured" category
 */
export function getDisplayCategory(post: WordPressPost): string {
  const embeddedData = extractEmbeddedData(post);

  if (!embeddedData.category) {
    return 'El Camino';
  }

  return embeddedData.category.name;
}

/**
 * Content sanitization and fallback generation
 */
// Cache for sanitized content to avoid repeated processing
const sanitizedContentCache = new Map<string, string>();

export function sanitizeHtmlContent(html: string): string {
  if (!html || typeof html !== 'string') return '';

  // Check cache first
  if (sanitizedContentCache.has(html)) {
    return sanitizedContentCache.get(html)!;
  }

  // Optimized single-pass regex replacement
  const sanitized = html
    .replace(/<[^>]*>/g, '')
    .replace(/&(?:amp|lt|gt|quot|#039);/g, (match) => {
      switch (match) {
        case '&amp;':
          return '&';
        case '&lt;':
          return '<';
        case '&gt;':
          return '>';
        case '&quot;':
          return '"';
        case '&#039;':
          return "'";
        default:
          return match;
      }
    })
    .trim();

  // Cache the result (limit cache size to prevent memory issues)
  if (sanitizedContentCache.size < 1000) {
    sanitizedContentCache.set(html, sanitized);
  }

  return sanitized;
}

export function generateFallbackContent(
  post: WordPressPost
): WordPressFallbackContent {
  const cleanTitle =
    post.title.typed?.trim() ||
    sanitizeHtmlContent(post.title.rendered) ||
    'Untitled Article';
  const cleanExcerpt =
    post.excerpt.typed?.trim() || sanitizeHtmlContent(post.excerpt.rendered);

  return {
    title: cleanTitle,
    excerpt: cleanExcerpt || 'Read this interesting article from El Camino.',
    imageAlt: `Featured image for: ${cleanTitle}`,
  };
}

/**
 * Check if post/page has valid featured image
 */
export function hasFeaturedImage(post: WordPressPost | WordPressPage): boolean {
  return !!post._embedded?.['wp:featuredmedia']?.[0]?.source_url;
}

export interface NewsFilterOptions {
  categories: Array<{ name: string; slug: string; count: number }>;
  tags: Array<{ name: string; slug: string; count: number }>;
  authors: Array<{ name: string; slug: string; count: number }>;
  dateRanges: Array<{ name: string; value: string; count: number }>;
}

export interface NewsFilterState {
  search: string;
  sort: 'newest' | 'oldest' | 'alphabetical' | 'alphabetical-desc';
  categories: string[];
  tags: string[];
  authors: string[];
  dateRange: string;
}

export interface ProcessedNewsData {
  allPosts: WordPressPost[];
  featuredPost: WordPressPost | null;
  regularPosts: WordPressPost[];
  filterOptions: NewsFilterOptions;
}

/**
 * Build filter options from posts data
 */
export function buildFilterOptions(
  posts: WordPressPost[],
  categories: Array<{ name: string; slug: string; count: number }>,
  tags: Array<{ name: string; slug: string; count: number }>
): NewsFilterOptions {
  // Build author counts
  const authorCounts = new Map<
    string,
    { name: string; slug: string; count: number }
  >();

  posts.forEach((post) => {
    const embeddedData = extractEmbeddedData(post);
    if (embeddedData.author) {
      const authorSlug = embeddedData.author.name
        .toLowerCase()
        .replace(/\s+/g, '-');
      const existing = authorCounts.get(authorSlug);
      if (existing) {
        existing.count++;
      } else {
        authorCounts.set(authorSlug, {
          name: embeddedData.author.name,
          slug: authorSlug,
          count: 1,
        });
      }
    }
  });

  // Build date range counts
  const now = new Date();
  const oneWeekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const oneMonthAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  const oneYearAgo = new Date(now.getTime() - 365 * 24 * 60 * 60 * 1000);

  const dateRanges = [
    {
      name: 'Past week',
      value: 'week',
      count: posts.filter((post) => new Date(post.date) >= oneWeekAgo).length,
    },
    {
      name: 'Past month',
      value: 'month',
      count: posts.filter((post) => new Date(post.date) >= oneMonthAgo).length,
    },
    {
      name: 'Past year',
      value: 'year',
      count: posts.filter((post) => new Date(post.date) >= oneYearAgo).length,
    },
  ].filter((range) => range.count > 0);

  return {
    categories,
    tags,
    authors: Array.from(authorCounts.values()).sort(
      (a, b) => b.count - a.count
    ),
    dateRanges,
  };
}
