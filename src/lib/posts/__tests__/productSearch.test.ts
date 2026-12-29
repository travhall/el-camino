import { describe, it, expect } from 'vitest';
import type { CategoryHierarchy, Product } from '@/lib/square/types';
import {
  missingProductIds,
  pickerCategories,
  toPickerProduct,
} from '../productSearch';
import type { PostDoc } from '../types';

const product = (id: string, title: string, brand?: string) =>
  ({
    id,
    title,
    brand,
    price: 25,
    image: `https://img/${id}`,
  }) as Product;

const CATALOG = [
  product('A', 'Classic Tee', 'Acme'),
  product('B', 'Deck 8.0', 'Zeta'),
  product('C', 'Wheels'),
];

const picks = (...ids: string[]) => ({
  type: 'products' as const,
  attrs: { items: ids.map((id) => ({ id, name: id })) },
});

describe('toPickerProduct', () => {
  it('answers with what a picker shows and filters by', () => {
    const tee = { ...CATALOG[0], categories: ['TEES'] };

    expect(toPickerProduct(tee, new Set(['A']))).toEqual({
      id: 'A',
      name: 'Classic Tee',
      price: 25,
      image: 'https://img/A',
      brand: 'Acme',
      categories: ['TEES'],
      soldOut: true,
    });
  });

  it('has an empty brand and no categories where Square has none', () => {
    expect(toPickerProduct(CATALOG[2], new Set())).toMatchObject({
      brand: '',
      categories: [],
      soldOut: false,
    });
  });
});

describe('pickerCategories', () => {
  const category = (id: string) => ({
    id,
    name: `${id} name`,
    slug: id,
    isTopLevel: false,
  });
  const hierarchy: CategoryHierarchy[] = [
    {
      category: category('BOARDS'),
      subcategories: [category('DECKS'), category('EMPTY')],
    },
    { category: category('GIFTS'), subcategories: [] },
  ];

  it('offers subcategories, or a top one with none, that hold a Product', () => {
    const products = [
      { ...CATALOG[0], categories: ['BOARDS', 'DECKS'] },
      { ...CATALOG[1], categories: ['GIFTS'] },
    ];

    expect(pickerCategories(hierarchy, products)).toEqual([
      { id: 'DECKS', name: 'DECKS name' },
      { id: 'GIFTS', name: 'GIFTS name' },
    ]);
  });
});

describe('missingProductIds', () => {
  const doc: PostDoc = {
    type: 'doc',
    content: [
      picks('A', 'GONE'),
      { type: 'blockquote', content: [picks('ALSO', 'GONE')] },
    ],
  };

  it('names each Product the catalog no longer has, once', () => {
    expect(missingProductIds(doc, CATALOG)).toEqual(['GONE', 'ALSO']);
  });

  // An empty catalog is what a failed read looks like.
  it('flags nothing when there is no catalog to compare with', () => {
    expect(missingProductIds(doc, [])).toEqual([]);
  });
});
