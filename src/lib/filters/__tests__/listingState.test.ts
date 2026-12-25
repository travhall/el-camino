import { describe, it, expect } from 'vitest';
import {
  readListingState,
  listingUrl,
  collapseCategories,
  compareForSort,
  effectivePrice,
  orderForListing,
  withAncestorCategories,
  hasSelection,
  type ListingState,
} from '../listingState';

const empty: ListingState = {
  brands: [],
  categories: [],
  availability: false,
  onSale: false,
  sort: 'brand',
};
const apparel = { path: '/category/apparel', children: ['tees', 'hats'] };

describe('readListingState', () => {
  it('reads filters and sort from the query', () => {
    expect(
      readListingState(
        '/shop/all',
        '?brands=A&brands=B&categories=apparel&availability=true&onSale=true&sort=price-desc'
      )
    ).toEqual({
      brands: ['A', 'B'],
      categories: ['apparel'],
      availability: true,
      onSale: true,
      sort: 'price-desc',
    });
  });

  it('falls back to brand order for an unknown sort', () => {
    expect(readListingState('/shop/all', '?sort=newest').sort).toBe('brand');
  });

  it('ticks the box of a subcategory page', () => {
    expect(
      readListingState('/category/apparel/tees', '', apparel).categories
    ).toEqual(['tees']);
  });

  it('lets the query win over the path', () => {
    expect(
      readListingState('/category/apparel/tees', '?categories=hats', apparel)
        .categories
    ).toEqual(['hats']);
  });

  it('ticks nothing on the parent page', () => {
    expect(
      readListingState('/category/apparel', '', apparel).categories
    ).toEqual([]);
  });
});

describe('listingUrl', () => {
  it('keeps the current path outside category pages', () => {
    expect(listingUrl(empty, '/shop/all')).toBe('/shop/all');
    expect(
      listingUrl({ ...empty, brands: ['A B'], sort: 'price-asc' }, '/shop/all')
    ).toBe('/shop/all?brands=A+B&sort=price-asc');
  });

  it('uses the subcategory address when exactly one is ticked', () => {
    expect(
      listingUrl(
        { ...empty, categories: ['hats'], brands: ['A'] },
        '/category/apparel',
        apparel
      )
    ).toBe('/category/apparel/hats?brands=A');
  });

  it('uses the parent address for none or several', () => {
    expect(listingUrl(empty, '/category/apparel/tees', apparel)).toBe(
      '/category/apparel'
    );
    expect(
      listingUrl(
        { ...empty, categories: ['tees', 'hats'] },
        '/category/apparel/tees',
        apparel
      )
    ).toBe('/category/apparel?categories=tees&categories=hats');
  });
});

describe('hasSelection', () => {
  it('ignores sort', () => {
    expect(hasSelection({ ...empty, sort: 'price-asc' })).toBe(false);
    expect(hasSelection({ ...empty, onSale: true })).toBe(true);
  });
});

describe('collapseCategories', () => {
  it('drops the children of a ticked parent', () => {
    const tree = { apparel: ['tees', 'hats'], skate: ['decks'] };
    expect(
      collapseCategories(['apparel', 'tees', 'hats', 'decks'], tree)
    ).toEqual(['apparel', 'decks']);
  });
});

describe('sorting', () => {
  const card = (rank: number, price: number) => ({ rank, price });

  it('orders by price, then by brand order', () => {
    const cards = [card(0, 20), card(1, 10), card(2, 20)];
    expect([...cards].sort(compareForSort('price-asc'))).toEqual([
      card(1, 10),
      card(0, 20),
      card(2, 20),
    ]);
    expect([...cards].sort(compareForSort('price-desc'))).toEqual([
      card(0, 20),
      card(2, 20),
      card(1, 10),
    ]);
    expect([...cards].sort(compareForSort('brand'))).toEqual(cards);
  });

  it('uses the price the card shows, the sale price when on sale', () => {
    const product = {
      price: 30,
      variations: [{ saleInfo: { salePrice: 12 } }, {}],
    };
    expect(effectivePrice(product)).toBe(12);
    expect(effectivePrice({ price: 30 })).toBe(30);
  });

  it('returns products in the asked order, each with its brand rank', () => {
    const products = [
      { id: 'a', price: 20 },
      { id: 'b', price: 10 },
    ];
    expect(
      orderForListing(products, 'price-asc').map((e) => [e.product.id, e.rank])
    ).toEqual([
      ['b', 1],
      ['a', 0],
    ]);
  });
});

describe('withAncestorCategories', () => {
  it('adds the parent of a subcategory once', () => {
    const tree = [{ id: 'APP', subcategories: [{ id: 'TEE' }] }];
    expect(
      withAncestorCategories(
        [{ categories: ['TEE'] }, { categories: ['APP', 'TEE'] }, {}],
        tree
      )
    ).toEqual([
      { categories: ['TEE', 'APP'] },
      { categories: ['APP', 'TEE'] },
      {},
    ]);
  });
});
