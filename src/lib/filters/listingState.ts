// What a listing page (Shop All, Sale, a category) is showing, and the address
// that says so. Pure, so the server pages and the browser scripts agree.

export const SORT_OPTIONS = [
  { key: 'brand', label: 'Brand: A to Z' },
  { key: 'price-asc', label: 'Price: low to high' },
  { key: 'price-desc', label: 'Price: high to low' },
] as const;

export type SortKey = (typeof SORT_OPTIONS)[number]['key'];

export interface ListingState {
  brands: string[];
  categories: string[];
  availability: boolean;
  onSale: boolean;
  sort: SortKey;
}

/** A category page: the top category's address and its subcategory slugs. */
export interface CategoryBase {
  path: string;
  children: string[];
}

export function sortKey(value: string | null | undefined): SortKey {
  return SORT_OPTIONS.find((o) => o.key === value)?.key ?? 'brand';
}

export function readListingState(
  pathname: string,
  search: string,
  base?: CategoryBase
): ListingState {
  const params = new URLSearchParams(search);
  let categories = params.getAll('categories').filter(Boolean);

  // /category/apparel/tees is the Apparel page with Tees ticked
  if (categories.length === 0 && base) {
    const child = base.children.find((c) => pathname === `${base.path}/${c}`);
    if (child) categories = [child];
  }

  return {
    brands: params.getAll('brands').filter(Boolean),
    categories,
    availability: params.get('availability') === 'true',
    onSale: params.get('onSale') === 'true',
    sort: sortKey(params.get('sort')),
  };
}

export function listingUrl(
  state: ListingState,
  pathname: string,
  base?: CategoryBase
): string {
  let path = pathname;
  let categories = state.categories;

  if (base) {
    const only =
      categories.length === 1 && base.children.includes(categories[0])
        ? categories[0]
        : null;
    path = only ? `${base.path}/${only}` : base.path;
    if (only) categories = [];
  }

  const params = new URLSearchParams();
  state.brands.forEach((b) => params.append('brands', b));
  categories.forEach((c) => params.append('categories', c));
  if (state.availability) params.set('availability', 'true');
  if (state.onSale) params.set('onSale', 'true');
  if (state.sort !== 'brand') params.set('sort', state.sort);

  const query = params.toString();
  return query ? `${path}?${query}` : path;
}

/** Whether anything is narrowing the list. Sort order does not. */
export function hasSelection(state: ListingState): boolean {
  return (
    state.brands.length > 0 ||
    state.categories.length > 0 ||
    state.availability ||
    state.onSale
  );
}

/** A ticked parent already covers its subcategories, so only it is kept. */
export function collapseCategories(
  checked: string[],
  childrenOf: Record<string, string[]>
): string[] {
  const covered = new Set(checked.flatMap((slug) => childrenOf[slug] ?? []));
  return checked.filter((slug) => !covered.has(slug));
}

/** `rank` is the card's place in the default (brand) order. */
export function compareForSort(sort: SortKey) {
  return (
    a: { rank: number; price: number },
    b: { rank: number; price: number }
  ): number => {
    if (sort === 'price-asc') return a.price - b.price || a.rank - b.rank;
    if (sort === 'price-desc') return b.price - a.price || a.rank - b.rank;
    return a.rank - b.rank;
  };
}

interface Priced {
  price: number;
  variations?: { saleInfo?: { salePrice?: number } }[];
}

/** The price the card shows: its first variation's sale price, else its own. */
export function effectivePrice(product: Priced): number {
  return product.variations?.[0]?.saleInfo?.salePrice || product.price;
}

/** Products (given in brand order) in the asked order, each with its rank. */
export function orderForListing<T extends Priced>(
  products: T[],
  sort: SortKey
): { product: T; rank: number; price: number }[] {
  return products
    .map((product, rank) => ({
      product,
      rank,
      price: effectivePrice(product),
    }))
    .sort(compareForSort(sort));
}

/**
 * Ticking a category must also find what is filed only under one of its
 * subcategories, so each product is given its parent ids too.
 */
export function withAncestorCategories<T extends { categories?: string[] }>(
  products: T[],
  tree: { id: string; subcategories: { id: string }[] }[]
): T[] {
  return products.map((product) => {
    const own = product.categories;
    if (!own?.length) return product;
    const parents = tree
      .filter(
        (parent) =>
          !own.includes(parent.id) &&
          parent.subcategories.some((sub) => own.includes(sub.id))
      )
      .map((parent) => parent.id);
    return parents.length
      ? { ...product, categories: [...own, ...parents] }
      : product;
  });
}
