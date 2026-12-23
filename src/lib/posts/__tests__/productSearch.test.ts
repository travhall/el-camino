import { describe, it, expect } from 'vitest';
import type { Product } from '@/lib/square/types';
import { missingProductIds, searchProducts } from '../productSearch';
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

describe('searchProducts', () => {
  it('answers with what a picker shows', () => {
    expect(searchProducts(CATALOG, 'tee')).toEqual([
      { id: 'A', name: 'Classic Tee', price: 25, image: 'https://img/A' },
    ]);
  });

  it.each([
    ['DECK', ['B']],
    ['acme', ['A']],
    ['  wheels  ', ['C']],
    ['nothing like it', []],
  ])('searches titles and brands, whatever the case: %j', (q, ids) => {
    expect(searchProducts(CATALOG, q).map((hit) => hit.id)).toEqual(ids);
  });

  it('gives the first 20 for no words, and never more', () => {
    const many = Array.from({ length: 30 }, (_, i) =>
      product(`P${i}`, `Tee ${i}`)
    );
    const first = many.slice(0, 20).map((one) => one.id);

    expect(searchProducts(many, '').map((hit) => hit.id)).toEqual(first);
    expect(searchProducts(many, 'tee').map((hit) => hit.id)).toEqual(first);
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
