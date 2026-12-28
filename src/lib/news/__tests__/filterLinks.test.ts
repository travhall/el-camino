/** The News filters' labels, chips and the addresses that take one off. */
import { describe, it, expect } from 'vitest';
import { newsChips, newsHref } from '../filterLinks';

const options = {
  categories: [{ name: 'Shop News', slug: 'shop-news', count: 1 }],
  tags: [{ name: 'Block Party', slug: 'block-party', count: 1 }],
};
const params = (query: string) => new URLSearchParams(query);

describe('newsHref', () => {
  it('drops one value of a repeated choice, and the page number', () => {
    expect(
      newsHref(params('tags=a&tags=b&page=3&view=list'), [
        { name: 'tags', value: 'a' },
      ])
    ).toBe('/news?tags=b&view=list');
  });

  it('drops a whole choice', () => {
    expect(
      newsHref(params('categories=a&categories=b&sort=oldest'), [
        { name: 'categories' },
      ])
    ).toBe('/news?sort=oldest');
  });

  it('is the bare page when nothing is left', () => {
    expect(newsHref(params('dateRange=week'), [{ name: 'dateRange' }])).toBe(
      '/news'
    );
  });
});

describe('newsChips', () => {
  it('names each picked choice and links to the page without it', () => {
    const chips = newsChips(
      params(
        'tags=block-party&categories=shop-news&dateRange=week&sort=oldest'
      ),
      options
    );
    expect(chips.map((c) => c.label)).toEqual([
      'Shop News',
      'Block Party',
      'Past week',
    ]);
    expect(chips[1].href).toBe(
      '/news?categories=shop-news&dateRange=week&sort=oldest'
    );
  });

  it('falls back to the slug, and ignores a date range that does not exist', () => {
    const chips = newsChips(params('tags=gone&dateRange=decade'), options);
    expect(chips.map((c) => c.label)).toEqual(['gone']);
  });

  it('is empty for search and sort alone', () => {
    expect(newsChips(params('search=x&sort=oldest'), options)).toEqual([]);
  });
});
