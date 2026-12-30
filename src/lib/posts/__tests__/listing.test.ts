import { describe, it, expect } from 'vitest';
import type { Product } from '@/lib/square/types';
import { groups, listing, viewOf, type View } from '../listing';
import type { PostContent, PostRecord } from '../types';

const NOW = new Date('2026-12-22T12:00:00.000Z');

const content = (title: string, over: Partial<PostContent> = {}) =>
  ({
    title,
    doc: { type: 'doc', content: [] },
    section: 'shop-news',
    event: false,
    featured: false,
    tags: [],
    summary: '',
    cover: null,
    ...over,
  }) as PostContent;

const record = (id: string, over: Partial<PostRecord> = {}): PostRecord => ({
  id,
  kind: 'post',
  slug: null,
  draft: content(id),
  published: null,
  author: 'Ty',
  publishedAt: null,
  updatedAt: '2026-12-20T18:00:00.000Z',
  trashedAt: null,
  ...over,
});

const published = (id: string, over: Partial<PostRecord> = {}) =>
  record(id, {
    slug: id,
    published: content(id),
    publishedAt: '2026-03-31T15:00:00.000Z',
    ...over,
  });

describe('listing', () => {
  it('marks a draft nothing was written in, for the list to hide', () => {
    const blank = content('', {
      doc: { type: 'doc', content: [{ type: 'paragraph' }] },
    });
    const with_ = (id: string, over: Partial<PostContent>) =>
      record(id, { draft: { ...blank, ...over } });

    const { posts } = listing(
      [
        with_('blank', {}),
        with_('titled', { title: 'x' }),
        with_('covered', {
          cover: { mediaId: 'a'.repeat(32), width: 1, height: 1 },
        }),
        with_('tagged', { tags: [{ name: 'x', slug: 'x' }] }),
        with_('pictured', {
          doc: {
            type: 'doc',
            content: [{ type: 'embed', attrs: { provider: 'vimeo', id: '1' } }],
          },
        }),
      ],
      NOW
    );

    expect(posts).toHaveLength(5);
    expect(posts.filter((row) => row.blank).map((row) => row.id)).toEqual([
      'blank',
    ]);
  });

  it('says where each post stands', () => {
    const { posts } = listing(
      [
        record('draft'),
        published('live'),
        published('changed', { draft: content('changed', { summary: 'x' }) }),
      ],
      NOW
    );

    expect(
      Object.fromEntries(posts.map((row) => [row.id, [row.status, row.date]]))
    ).toEqual({
      draft: ['Draft', 'Saved Dec 20'],
      live: ['Published', 'Mar 31, 2026'],
      changed: [
        'Published · unpublished changes',
        'Live since Mar 31 · edited Dec 20',
      ],
    });
  });

  it('says enough to tell one post from another', () => {
    const draft = content('a', {
      section: 'skate-jam',
      cover: { mediaId: 'b'.repeat(32), width: 1, height: 1 },
    });

    const [full, bare] = listing(
      [record('a', { draft }), record('b')],
      NOW
    ).posts;

    expect(full).toMatchObject({
      section: 'Skate Jam',
      cover: 'b'.repeat(32),
    });
    expect(bare).toMatchObject({ section: 'Shop News' });
    expect(bare.cover).toBeUndefined();
  });

  it('takes the first photo where there is no cover, as the site does', () => {
    const draft = content('a', {
      doc: {
        type: 'doc',
        content: [
          {
            type: 'photo',
            attrs: {
              mediaId: 'c'.repeat(32),
              width: 1,
              height: 1,
              alt: '',
              caption: '',
            },
          },
        ],
      },
    });

    const [row] = listing([record('a', { draft })], NOW).posts;

    expect(row.cover).toBe('c'.repeat(32));
    expect(row.noCover).toBeUndefined();
  });

  it('flags a titled post with no picture, not one still unnamed', () => {
    const unnamed = content('', { summary: 'x' });
    const { posts, pages } = listing(
      [
        record('named'),
        record('unnamed', { draft: unnamed }),
        record('terms', { kind: 'page' }),
      ],
      NOW
    );

    expect(posts.filter((row) => row.noCover).map((row) => row.id)).toEqual([
      'named',
    ]);
    expect(pages[0].noCover).toBeUndefined();
  });

  it('carries what the list sorts by and links to', () => {
    const [live, draft] = listing(
      [published('live'), record('b', { updatedAt: '2025-01-02T12:00:00Z' })],
      NOW
    ).posts;

    expect(live).toMatchObject({
      slug: 'live',
      edited: '2026-12-20T18:00:00.000Z',
    });
    expect(draft.slug).toBeUndefined();
    expect(draft.date).toBe('Saved Jan 2, 2025');
  });

  it('gives a legal page no section or cover to show', () => {
    const draft = content('Terms', { summary: 'x' });
    const [page] = listing(
      [record('terms', { kind: 'page', draft })],
      NOW
    ).pages;

    expect(page.section).toBeUndefined();
  });

  // The store keeps the order of keys it is given, which is not the same for a
  // draft the editor saved and one the importer wrote.
  it('does not call a post changed for the order of its keys', () => {
    const draft = content('a');
    const reordered = Object.fromEntries(
      Object.entries(draft).reverse()
    ) as unknown as PostContent;

    const { posts } = listing(
      [published('a', { draft, published: reordered })],
      NOW
    );

    expect(posts[0].status).toBe('Published');
  });

  it('puts the newest first: by publication, else by the last save', () => {
    const { posts } = listing([published('march'), record('yesterday')], NOW);

    expect(posts.map((row) => row.id)).toEqual(['yesterday', 'march']);
  });

  it('names a post without a title', () => {
    const draft = content('  ', { summary: 'x' });
    const { posts } = listing([record('a', { draft })], NOW);

    expect(posts[0].title).toBe('Untitled');
  });

  it('keeps legal pages apart, in the order the footer has them', () => {
    const page = (id: string, slug: string) =>
      published(id, { kind: 'page', slug });
    const { posts, pages } = listing(
      [
        page('t', 'terms-and-conditions'),
        page('p', 'privacy-policy'),
        page('x', 'privacy-policy-2'),
      ],
      NOW
    );

    expect(posts).toEqual([]);
    expect(pages.map((row) => row.id)).toEqual(['p', 't', 'x']);
  });

  it('counts the picked Products the catalog no longer has', () => {
    const draft = content('a', {
      doc: {
        type: 'doc',
        content: [
          {
            type: 'products',
            attrs: {
              items: [
                { id: 'HERE', name: 'Here' },
                { id: 'GONE', name: 'Gone' },
              ],
            },
          },
        ],
      },
    });
    const records = [published('a', { draft }), record('b')];
    const catalog = [{ id: 'HERE' } as Product];
    const missing = (products: Product[]) =>
      Object.fromEntries(
        listing(records, NOW, products).posts.map((row) => [
          row.id,
          row.missing,
        ])
      );

    expect(missing(catalog)).toEqual({ a: 1, b: 0 });
    // A catalog that could not be read flags nothing.
    expect(missing([])).toEqual({ a: 0, b: 0 });
  });

  it('lists the Trash of the last 30 days, the newest deletion first', () => {
    const { posts, trash } = listing(
      [
        record('old', { trashedAt: '2026-11-21T12:00:00.000Z' }),
        record('recent', { trashedAt: '2026-11-23T12:00:00.000Z' }),
        record('today', { trashedAt: '2026-12-22T11:00:00.000Z' }),
      ],
      NOW
    );

    expect(posts).toEqual([]);
    expect(trash.map((row) => row.id)).toEqual(['today', 'recent']);
  });
});

describe('who has the big card on the home page', () => {
  const ticked = (id: string, over: Partial<PostRecord> = {}) =>
    published(id, { published: content(id, { featured: true }), ...over });
  const older = { publishedAt: '2026-01-01T15:00:00.000Z' };
  const newer = { publishedAt: '2026-05-01T15:00:00.000Z' };
  const holders = (records: PostRecord[], shown = true) =>
    listing(records, NOW, [], shown)
      .posts.filter((row) => row.bigCard)
      .map((row) => row.id);

  it('is the ticked post, however old', () => {
    expect(holders([published('new', newer), ticked('old', older)])).toEqual([
      'old',
    ]);
  });

  it('is the newest ticked one of several', () => {
    expect(holders([ticked('old', older), ticked('new', newer)])).toEqual([
      'new',
    ]);
  });

  it('is the newest published post when none is ticked', () => {
    expect(
      holders([
        record('draft'),
        published('old', older),
        published('new', newer),
      ])
    ).toEqual(['new']);
  });

  it('counts what is published, not what is in the draft', () => {
    const unsent = published('old', {
      ...older,
      draft: content('old', { featured: true }),
    });

    expect(holders([unsent, published('new', newer)])).toEqual(['new']);
  });

  it('is not said while visitors read WordPress', () => {
    expect(holders([published('a')], false)).toEqual([]);
  });
});

const eventOn = (date: string, name = 'Jam') =>
  ({
    type: 'event',
    attrs: {
      name,
      date,
      start: '',
      end: '',
      location: '',
      description: '',
      url: '',
      registrationRequired: false,
      photo: null,
    },
  }) as const;

const happening = (id: string, ...dates: string[]) =>
  record(id, {
    draft: content(id, {
      event: true,
      doc: { type: 'doc', content: dates.map((date) => eventOn(date)) },
    }),
  });

describe('what a row can be found by', () => {
  it('is its title, section, tags and event names, in small letters', () => {
    const draft = content('Deck Night', {
      section: 'skate-jam',
      tags: [{ name: 'Flip Tricks', slug: 'flip-tricks' }],
      doc: { type: 'doc', content: [eventOn('2027-01-09', 'Best Trick')] },
    });

    const [found] = listing([record('a', { draft })], NOW).posts;

    for (const word of ['deck night', 'skate jam', 'flip tricks', 'best trick'])
      expect(found.search).toContain(word);
  });
});

describe('the date of an event', () => {
  const dated = (post: PostRecord) => listing([post], NOW).posts[0];

  it('is the next one still to come', () => {
    const row = dated(happening('a', '2026-01-01', '2027-03-01', '2027-01-09'));

    expect(row.event).toEqual({
      date: '2027-01-09',
      day: 'Jan 9, 2027',
      past: false,
    });
  });

  it('is the latest one once all are over', () => {
    const row = dated(happening('a', '2026-01-01', '2026-06-01'));

    expect(row.event).toMatchObject({ date: '2026-06-01', past: true });
  });

  it('is not past on the day itself', () => {
    expect(dated(happening('a', '2026-12-22')).event?.past).toBe(false);
  });

  it('is unknown for a ticked post with no event in it', () => {
    const draft = content('a', { event: true });

    expect(dated(record('a', { draft })).event).toEqual({ past: false });
    expect(dated(record('b')).event).toBeUndefined();
  });
});

describe('the views of the list', () => {
  const { posts } = listing(
    [
      record('draft'),
      published('live'),
      published('changed', { draft: content('changed again') }),
      happening('later', '2027-03-01'),
      happening('soon', '2027-01-09'),
      happening('gone', '2026-06-01'),
      happening('older', '2026-01-01'),
      record('undated', { draft: content('u', { event: true }) }),
    ],
    NOW
  );
  const shown = (view: View) =>
    Object.fromEntries(
      groups(posts, view).map(({ name, list }) => [
        name,
        list.map((row) => row.id).sort(),
      ])
    );

  it('shows everything under All', () => {
    expect(shown('all').Posts).toHaveLength(8);
  });

  it('counts unpublished changes as a draft and as published', () => {
    expect(shown('drafts')['Not published']).toContain('changed');
    expect(shown('drafts')['Not published']).not.toContain('live');
    expect(shown('published').Published).toEqual(['changed', 'live']);
  });

  it('splits events into what is coming and what has been', () => {
    const inOrder = groups(posts, 'events').map(({ name, list }) => [
      name,
      list.map((row) => row.id),
    ]);

    expect(inOrder).toEqual([
      ['Upcoming', ['soon', 'later']],
      ['Past', ['gone', 'older']],
      ['No date', ['undated']],
    ]);
  });

  it('keeps one empty group when a view has nothing', () => {
    expect(groups([], 'events')).toEqual([{ name: 'Events', list: [] }]);
  });

  it('reads the view from the address, or shows everything', () => {
    expect(viewOf('events')).toBe('events');
    expect(viewOf('nonsense')).toBe('all');
    expect(viewOf(null)).toBe('all');
  });
});
