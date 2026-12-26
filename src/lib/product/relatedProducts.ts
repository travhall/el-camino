// /src/lib/product/relatedProducts.ts

import type { Product } from '@/lib/square/types';
import { fetchCategoryHierarchy } from '@/lib/square/categories';

/**
 * Configuration for related products algorithm
 */
export interface RelatedProductsConfig {
  maxResults: number;
  excludeOutOfStock?: boolean;
  /** Leave the source's brand out, for a page that gives it a row of its own. */
  excludeSameBrand?: boolean;
}

/**
 * Result from related products search
 */
export interface RelatedProductsResult {
  products: Product[];
  /** Each product's relationship score, parallel to `products` (see RELATION_SCORE). */
  scores: number[];
  /**
   * Slug of the source's category as the scorer resolved it. "Same category"
   * scores mean this category, which can be broader than the source's
   * breadcrumb leaf (a pant is in Bottoms, but its reporting category is
   * Apparel), so a heading must name this one.
   */
  categorySlug?: string;
  matchType:
    'brand-category' | 'category-only' | 'brand-only' | 'complementary';
  confidence: 'high' | 'medium' | 'low';
}

/**
 * How strongly a candidate relates to the source product. The tiers are kept
 * as named constants because callers describe a result by which tiers it
 * contains (see describeRelatedSection).
 */
export const RELATION_SCORE = {
  BRAND_AND_COMPLEMENTARY: 100,
  BRAND_AND_CATEGORY: 80,
  COMPLEMENTARY: 60,
  CATEGORY: 40,
  BRAND: 20,
} as const;

/**
 * Complementary category mapping for skateboard products
 * Maps primary categories to related categories that complete a setup cSpell:ignore griptape
 */
const COMPLEMENTARY_CATEGORIES: Record<string, string[]> = {
  decks: ['trucks', 'wheels', 'bearings', 'hardware', 'grip-tape', 'griptape'],
  trucks: ['decks', 'wheels', 'bearings', 'hardware'],
  wheels: ['trucks', 'bearings', 'bearings-spacers'],
  bearings: ['decks', 'trucks', 'wheels'],
  hardware: ['decks', 'trucks'],
  'grip-tape': ['decks'],
  griptape: ['decks'],
  apparel: ['footwear', 'accessories'],
  footwear: ['apparel', 'accessories', 'insoles'],
  accessories: ['apparel', 'footwear'],
};

/**
 * Build a flat category-ID → slug map from the category hierarchy,
 * so real Square category IDs on a product can be resolved to the
 * human-readable slugs COMPLEMENTARY_CATEGORIES is keyed by.
 */
async function buildCategoryIdToSlugMap(): Promise<Record<string, string>> {
  const hierarchy = await fetchCategoryHierarchy();
  const idToSlug: Record<string, string> = {};

  for (const { category, subcategories } of hierarchy) {
    idToSlug[category.id] = category.slug;
    for (const subcategory of subcategories) {
      idToSlug[subcategory.id] = subcategory.slug;
    }
  }

  return idToSlug;
}

/**
 * Resolve a product's category slug from its real category fields
 * (Square category IDs), preferring its reporting category.
 */
function resolveCategorySlug(
  product: Product,
  idToSlug: Record<string, string>
): string | undefined {
  if (product.reportingCategoryId && idToSlug[product.reportingCategoryId]) {
    return idToSlug[product.reportingCategoryId];
  }

  const firstCategoryId = product.categories?.[0];
  if (firstCategoryId && idToSlug[firstCategoryId]) {
    return idToSlug[firstCategoryId];
  }

  return undefined;
}

function isSameBrand(a: Product, b: Product): boolean {
  return !!a.brand && a.brand.toLowerCase() === b.brand?.toLowerCase();
}

/**
 * An order for equal candidates that differs from one source to the next, so
 * every page does not show the first few in the catalog. It is fixed for a
 * given pair, as a cached page needs.
 */
function shuffleKey(sourceId: string, candidateId: string): number {
  let hash = 0x811c9dc5;
  for (const char of `${sourceId}/${candidateId}`) {
    hash = Math.imul(hash ^ char.charCodeAt(0), 0x01000193);
  }
  return hash >>> 0;
}

/**
 * Score a product based on its relationship to the source product
 * Scoring system:
 * - Same brand + complementary category: 100 points
 * - Same brand + same category: 80 points
 * - Complementary category only: 60 points
 * - Same category only: 40 points
 * - Same brand only: 20 points
 */
function scoreProduct(
  sourceProduct: Product,
  candidateProduct: Product,
  sourceCategorySlug?: string,
  candidateCategorySlug?: string
): number {
  let score = 0;

  const sameBrand = isSameBrand(sourceProduct, candidateProduct);

  const sameCategory =
    sourceCategorySlug &&
    candidateCategorySlug &&
    sourceCategorySlug === candidateCategorySlug;

  const isComplementary =
    sourceCategorySlug &&
    candidateCategorySlug &&
    COMPLEMENTARY_CATEGORIES[sourceCategorySlug]?.includes(
      candidateCategorySlug
    );

  // Calculate score
  if (sameBrand && isComplementary) {
    score = RELATION_SCORE.BRAND_AND_COMPLEMENTARY;
  } else if (sameBrand && sameCategory) {
    score = RELATION_SCORE.BRAND_AND_CATEGORY;
  } else if (isComplementary) {
    score = RELATION_SCORE.COMPLEMENTARY;
  } else if (sameCategory) {
    score = RELATION_SCORE.CATEGORY;
  } else if (sameBrand) {
    score = RELATION_SCORE.BRAND;
  }

  return score;
}

/**
 * Get related products for a given product
 * @param sourceProduct The product to find related products for
 * @param allProducts All available products to search through
 * @param config Configuration options
 * @returns RelatedProductsResult
 */
export async function getRelatedProducts(
  sourceProduct: Product,
  allProducts: Product[],
  config: RelatedProductsConfig = { maxResults: 6 }
): Promise<RelatedProductsResult> {
  const idToSlug = await buildCategoryIdToSlugMap();
  const sourceCategorySlug = resolveCategorySlug(sourceProduct, idToSlug);

  // Score and filter products
  const scoredProducts = allProducts
    .filter((p) => {
      // Exclude the source product
      if (p.id === sourceProduct.id) return false;
      if (config.excludeSameBrand && isSameBrand(sourceProduct, p))
        return false;

      // Optionally exclude out of stock products
      if (config.excludeOutOfStock && !p.variations?.some((v) => v.inStock)) {
        return false;
      }

      return true;
    })
    .map((product) => ({
      product,
      score: scoreProduct(
        sourceProduct,
        product,
        sourceCategorySlug,
        resolveCategorySlug(product, idToSlug)
      ),
    }))
    .filter(({ score }) => score > 0) // Only keep products with a relationship
    .sort(
      (a, b) =>
        b.score - a.score ||
        shuffleKey(sourceProduct.id, a.product.id) -
          shuffleKey(sourceProduct.id, b.product.id)
    )
    .slice(0, config.maxResults); // Limit results

  // Determine match type and confidence
  let matchType: RelatedProductsResult['matchType'] = 'complementary';
  let confidence: RelatedProductsResult['confidence'] = 'low';

  if (scoredProducts.length > 0) {
    const topScore = scoredProducts[0].score;

    if (topScore === 100) {
      matchType = 'brand-category';
      confidence = 'high';
    } else if (topScore >= 80) {
      matchType = 'brand-category';
      confidence = 'high';
    } else if (topScore >= 60) {
      matchType = 'complementary';
      confidence = 'medium';
    } else if (topScore >= 40) {
      matchType = 'category-only';
      confidence = 'medium';
    } else {
      matchType = 'brand-only';
      confidence = 'low';
    }
  }

  return {
    products: scoredProducts.map(({ product }) => product),
    scores: scoredProducts.map(({ score }) => score),
    categorySlug: sourceCategorySlug,
    matchType,
    confidence,
  };
}

/**
 * The rest of the source's brand, one category at a time with its own last in
 * each turn: a truck page shows the brand's shirt, not ten more trucks.
 */
export async function getBrandProducts(
  sourceProduct: Product,
  allProducts: Product[],
  maxResults: number
): Promise<Pick<RelatedProductsResult, 'products' | 'scores'>> {
  const idToSlug = await buildCategoryIdToSlugMap();
  const own = resolveCategorySlug(sourceProduct, idToSlug);
  const key = (p: Product) => shuffleKey(sourceProduct.id, p.id);

  const groups = new Map<string | undefined, Product[]>();
  allProducts
    .filter((p) => p.id !== sourceProduct.id && isSameBrand(sourceProduct, p))
    .sort((a, b) => key(a) - key(b))
    .forEach((p) => {
      const slug = resolveCategorySlug(p, idToSlug);
      groups.set(slug, [...(groups.get(slug) ?? []), p]);
    });
  const queues = [...groups]
    .sort(([a], [b]) => Number(a === own) - Number(b === own))
    .map(([, queue]) => queue);

  const products: Product[] = [];
  for (let turn = 0; products.length < maxResults; turn++) {
    const next = queues.flatMap((queue) => queue[turn] ?? []);
    if (!next.length) break;
    products.push(...next.slice(0, maxResults - products.length));
  }

  return {
    products,
    scores: products.map((p) =>
      scoreProduct(sourceProduct, p, own, resolveCategorySlug(p, idToSlug))
    ),
  };
}

/**
 * Get complementary categories for a given category
 * Useful for understanding product relationships
 */
export function getComplementaryCategories(categorySlug: string): string[] {
  return COMPLEMENTARY_CATEGORIES[categorySlug] || [];
}

/**
 * A section heading and "see all" destination that honestly describe a
 * related-products result.
 *
 * The result is a ranked blend (brand + category matches first, then weaker
 * ones, up to the cap), so a heading can only claim what every item in it
 * satisfies. Anything mixed gets the neutral heading and the whole shop.
 */
export interface RelatedSection {
  title: string;
  seeAll: { href: string; label: string };
}

const COMPLEMENTARY_SCORES: number[] = [
  RELATION_SCORE.BRAND_AND_COMPLEMENTARY,
  RELATION_SCORE.COMPLEMENTARY,
];
const SAME_CATEGORY_SCORES: number[] = [
  RELATION_SCORE.BRAND_AND_CATEGORY,
  RELATION_SCORE.CATEGORY,
];

/**
 * @param category The category the result was matched on (`result.categorySlug`,
 *   looked up for its name and url), not the source's breadcrumb leaf: items
 *   scored as "same category" share the former. Omit it when there is none.
 */
export function describeRelatedSection(
  source: Pick<Product, 'brand'>,
  result: Pick<RelatedProductsResult, 'products' | 'scores'>,
  category?: { name: string; url: string }
): RelatedSection {
  const { products, scores } = result;
  const brand = source.brand?.trim();
  const shop = { href: '/shop/all', label: 'See all products' };

  if (!products.length) return { title: 'You Might Also Like', seeAll: shop };

  // Every item is the source's brand: say so, and link to that brand
  if (
    brand &&
    products.every((p) => p.brand?.toLowerCase() === brand.toLowerCase())
  ) {
    return {
      title: `More from ${brand}`,
      seeAll: {
        href: `/shop/all?brands=${encodeURIComponent(brand)}`,
        label: `See all from ${brand}`,
      },
    };
  }

  // Every item completes a setup (trucks and wheels for a deck, ...). Their
  // category isn't the source's, so "see all" can't be the source's category.
  if (scores.every((s) => COMPLEMENTARY_SCORES.includes(s))) {
    return { title: 'Complete Your Setup', seeAll: shop };
  }

  // Every item is in the source's own category
  if (category && scores.every((s) => SAME_CATEGORY_SCORES.includes(s))) {
    return {
      title: `More in ${category.name}`,
      seeAll: { href: category.url, label: `See all ${category.name}` },
    };
  }

  return { title: 'You Might Also Like', seeAll: shop };
}
