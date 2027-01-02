import { describe, it, expect } from 'vitest';
import {
  buildFilterOptions,
  plainText,
  sectionName,
  type Article,
} from '../types';

const posted = (daysAgo: number) =>
  ({
    date: new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000).toISOString(),
  }) as Article;

describe('plainText', () => {
  // Shown as text, so an entity left in would be read out as typed.
  it('decodes the entities and drops the tags of HTML', () => {
    expect(
      plainText({
        rendered: 'Girl Skateboard&#8217;s <em>Mouse</em> &amp; more',
      })
    ).toBe('Girl Skateboard’s Mouse & more');
  });

  it('leaves words typed in the shop exactly as typed', () => {
    expect(plainText({ rendered: '', typed: 'Fish &amp; chips' })).toBe(
      'Fish &amp; chips'
    );
  });
});

describe('sectionName', () => {
  it('is the section, or the shop where that says nothing', () => {
    expect(sectionName({ section: { name: 'Demo', slug: 'demo' } })).toBe(
      'Demo'
    );
    expect(sectionName({ section: null })).toBe('El Camino');
  });
});

describe('buildFilterOptions', () => {
  it('passes categories and tags through unchanged', () => {
    const categories = [{ name: 'News', slug: 'news', count: 2 }];
    const tags = [{ name: 'Event', slug: 'event', count: 1 }];

    const result = buildFilterOptions([], categories, tags);

    expect(result.categories).toBe(categories);
    expect(result.tags).toBe(tags);
  });

  it('counts the posts in each date range, and leaves out empty ones', () => {
    const counts = (...posts: Article[]) =>
      buildFilterOptions(posts, [], []).dateRanges.map((r) => [
        r.value,
        r.count,
      ]);

    expect(counts(posted(1), posted(20), posted(5000))).toEqual([
      ['week', 1],
      ['month', 2],
      ['year', 2],
    ]);
    expect(counts(posted(5000))).toEqual([]);
  });
});
