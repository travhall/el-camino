// @vitest-environment node
/**
 * Server-rendered output of the two filter sidebars (plan 234):
 * - ListingLayout: the first paint (count, ticked boxes, chips) must match what
 *   the client draws once a filter changes, on mobile as well as desktop.
 * - NewsFilters: must not ship the filter options as a JSON blob for a
 *   `window.newsFilterOptions` global that nothing reads.
 */
import { describe, it, expect, vi } from 'vitest';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import ListingLayout from '../ListingLayout.astro';
import NewsFilters from '../NewsFilters.astro';

// The first render compiles each component through Vite, which can exceed the
// 5 s default under full-suite load. A slow cold start is not a bug.
vi.setConfig({ testTimeout: 20_000 });

async function render(
  component: Parameters<AstroContainer['renderToString']>[0],
  props: Record<string, unknown>,
  url = 'http://localhost/'
): Promise<string> {
  const container = await AstroContainer.create();
  return container.renderToString(component, {
    props,
    locals: { nonce: 'test' },
    request: new Request(url),
  });
}

/** The text of every element carrying `data-result-count`. */
function resultCounts(html: string): string[] {
  return [
    ...html.matchAll(/<p[^>]*data-result-count[^>]*>([\s\S]*?)<\/p>/g),
  ].map((m) => m[1].replace(/\s+/g, ' ').trim());
}

/** The `<input>` tag with this name and value. */
function input(html: string, name: string, value: string): string {
  return (
    html
      .match(/<input[^>]*>/g)
      ?.find(
        (tag) =>
          tag.includes(`name="${name}"`) && tag.includes(`value="${value}"`)
      ) ?? ''
  );
}

describe('ListingLayout', () => {
  const state = {
    brands: [],
    categories: [],
    availability: false,
    onSale: false,
    sort: 'brand',
  };
  const props = {
    title: 'Shop All',
    filterOptions: {
      brands: [{ name: 'Baker', slug: 'baker', count: 3 }],
      categories: [
        {
          id: 'A',
          name: 'Apparel',
          slug: 'apparel',
          count: 5,
          subcategories: [{ id: 'T', name: 'Tees', slug: 'tees', count: 2 }],
        },
      ],
      hasSale: true,
    },
    state,
    totalProducts: 34,
    filteredCount: 34,
  };

  it('reads "N products" in every count when nothing is filtered out', async () => {
    const html = await render(ListingLayout, props);
    expect(resultCounts(html)).toEqual(['34 products', '34 products']);
  });

  it('reads "X of N products" in every count when filtered', async () => {
    const html = await render(ListingLayout, { ...props, filteredCount: 4 });
    expect(resultCounts(html)).toEqual([
      '4 of 34 products',
      '4 of 34 products',
    ]);
  });

  it('ticks a chosen category with all under it, and draws its chip', async () => {
    const html = await render(ListingLayout, {
      ...props,
      state: { ...state, categories: ['apparel'], brands: ['Baker'] },
    });
    expect(input(html, 'categories', 'apparel')).toContain('checked');
    expect(input(html, 'categories', 'tees')).toContain('checked');
    expect(input(html, 'brands', 'Baker')).toContain('checked');
    expect(html).toContain('Remove Apparel filter');
    expect(html).not.toContain('Remove Tees filter');
  });

  it('ticks the chosen sort order', async () => {
    const html = await render(ListingLayout, {
      ...props,
      state: { ...state, sort: 'price-desc' },
    });
    expect(input(html, 'sort', 'price-desc')).toContain('checked');
    expect(input(html, 'sort', 'brand')).not.toContain('checked');
  });

  it('offers "On sale only" only when it has something to show', async () => {
    const none = {
      ...props,
      filterOptions: { ...props.filterOptions, hasSale: false },
    };
    expect(await render(ListingLayout, none)).not.toContain('name="onSale"');

    // Ticked from the address: it must stay, so that it can be unticked
    const ticked = await render(ListingLayout, {
      ...none,
      state: { ...state, onSale: true },
    });
    expect(input(ticked, 'onSale', 'true')).toContain('checked');
  });

  it('offers a clear link on the groups that have something ticked', async () => {
    const link = (html: string, group: string) =>
      html.match(
        new RegExp(`<button[^>]*data-clear-group="${group}"[^>]*>`)
      )?.[0] ?? '';

    const html = await render(ListingLayout, {
      ...props,
      state: { ...state, brands: ['Baker'] },
    });

    expect(link(html, 'brands')).toContain('Clear brand filters');
    expect(link(html, 'brands')).not.toContain('hidden');
    expect(link(html, 'categories')).toContain('hidden');
  });

  it('offers only the toggles the page asks for, as checkboxes', async () => {
    const all = await render(ListingLayout, props);
    expect(all).toContain('name="availability"');
    expect(all).toContain('name="onSale"');
    expect(all).not.toContain('role="switch"');

    const sale = await render(ListingLayout, {
      ...props,
      hideStockFilter: true,
      hideSaleFilter: true,
    });
    expect(sale).not.toContain('name="availability"');
    expect(sale).not.toContain('name="onSale"');
  });
});

describe('NewsFilters: no unused options blob', () => {
  const filterOptions = {
    categories: [{ name: 'Shop News', slug: 'shop-news', count: 3 }],
    tags: [{ name: 'Skate', slug: 'skate', count: 2 }],
    authors: [],
    dateRanges: [],
  };

  it('does not serialise the filter options into the page', async () => {
    const html = await render(NewsFilters, {
      filterOptions,
      totalPosts: 11,
      filteredCount: 11,
    });

    expect(html).not.toContain('id="news-filter-options"');
    expect(html).not.toContain('application/json');
  });

  it('still renders the filters themselves', async () => {
    const html = await render(NewsFilters, {
      filterOptions,
      totalPosts: 11,
      filteredCount: 11,
    });

    expect(html).toContain('Shop News');
    expect(input(html, 'tags', 'skate')).toContain('type="checkbox"');
  });
});

describe('NewsFilters: the shop filter look', () => {
  const props = {
    filterOptions: {
      categories: [{ name: 'Shop News', slug: 'shop-news', count: 3 }],
      tags: [
        { name: 'Event', slug: 'event', count: 2 },
        { name: 'Skate', slug: 'skate', count: 1 },
      ],
    },
    totalPosts: 3,
    filteredCount: 3,
  };

  it('lists tags as check boxes, ticked from the address', async () => {
    const html = await render(
      NewsFilters,
      props,
      'http://localhost/news?tags=skate'
    );
    expect(input(html, 'tags', 'skate')).toContain('checked');
    expect(input(html, 'tags', 'event')).not.toContain('checked');
    expect(input(html, 'tags', 'event')).toContain('type="checkbox"');
    expect(html).not.toContain('tag-filter-button');
  });
});
