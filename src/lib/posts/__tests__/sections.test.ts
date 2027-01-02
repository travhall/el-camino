import { describe, it, expect } from 'vitest';
import {
  addSection,
  countPosts,
  DEFAULT_SECTIONS,
  moveSection,
  removeSection,
  renameSection,
  sectionOf,
  type Change,
  type Sections,
} from '../sections';
import type { PostContent, PostRecord } from '../types';

const some: Sections = {
  list: [
    { slug: 'shop-news', name: 'Shop News' },
    { slug: 'contest', name: 'Contest' },
    { slug: 'demo', name: 'Demo' },
  ],
  moved: {},
};
const done = (change: Change): Sections => {
  if (!change.ok) throw new Error(change.problem);
  return change.sections;
};
const slugs = ({ list }: Sections) => list.map(({ slug }) => slug);

const content = (section: string, title = 'A post'): PostContent => ({
  title,
  doc: { type: 'doc', content: [] },
  section,
  event: false,
  featured: false,
  tags: [],
  summary: '',
  cover: null,
});
const record = (over: Partial<PostRecord>): PostRecord => ({
  id: 'a',
  kind: 'post',
  slug: null,
  draft: content('contest'),
  published: null,
  author: '',
  publishedAt: null,
  updatedAt: '2026-12-01T00:00:00.000Z',
  trashedAt: null,
  ...over,
});

describe('sectionOf', () => {
  it('starts as the sections WordPress had', () => {
    expect(sectionOf(DEFAULT_SECTIONS, 'skate-jam').name).toBe('Skate Jam');
  });

  it('is the first section for a slug nobody has', () => {
    expect(sectionOf(some, 'gone').slug).toBe('shop-news');
    expect(sectionOf(some, 'constructor').slug).toBe('shop-news');
  });
});

describe('addSection', () => {
  it('goes last, with its name tidied', () => {
    expect(done(addSection(some, '  Team   Riders ')).list.at(-1)).toEqual({
      slug: 'team-riders',
      name: 'Team Riders',
    });
  });

  it.each([
    ['', 'name'],
    ['!!!', 'name'],
    ['x'.repeat(41), 'name'],
    ['contest', 'duplicate'],
    ['Featured', 'duplicate'],
  ])('refuses "%s"', (name, problem) => {
    expect(addSection(some, name)).toEqual({ ok: false, problem });
  });

  it('does not take over the posts of a removed section', () => {
    const removed = done(removeSection(some, 'contest', 2, 'demo'));
    const again = done(addSection(removed, 'Contest'));
    expect(again.list.at(-1)!.slug).toBe('contest-2');
    expect(sectionOf(again, 'contest').slug).toBe('demo');
  });
});

describe('renameSection', () => {
  it('keeps the slug and the place', () => {
    const next = done(renameSection(some, 'contest', 'Contests'));
    expect(next.list[1]).toEqual({ slug: 'contest', name: 'Contests' });
  });

  it('allows a change of capitals only', () => {
    expect(renameSection(some, 'contest', 'CONTEST').ok).toBe(true);
  });

  it('refuses a name another has, and a section that is gone', () => {
    expect(renameSection(some, 'contest', 'demo')).toMatchObject({
      problem: 'duplicate',
    });
    expect(renameSection(some, 'gone', 'X')).toMatchObject({
      problem: 'missing',
    });
  });
});

describe('moveSection', () => {
  it('moves one place, and stays put at either end', () => {
    expect(slugs(done(moveSection(some, 'demo', -1)))).toEqual([
      'shop-news',
      'demo',
      'contest',
    ]);
    expect(done(moveSection(some, 'shop-news', -1))).toEqual(some);
    expect(done(moveSection(some, 'demo', 1))).toEqual(some);
    expect(moveSection(some, 'gone', 1)).toMatchObject({ problem: 'missing' });
  });
});

describe('removeSection', () => {
  it('needs somewhere for its posts to go', () => {
    for (const target of ['', 'contest', 'gone']) {
      expect(removeSection(some, 'contest', 1, target)).toMatchObject({
        problem: 'inuse',
      });
    }
    const next = done(removeSection(some, 'contest', 1, 'demo'));
    expect(slugs(next)).toEqual(['shop-news', 'demo']);
    expect(sectionOf(next, 'contest').slug).toBe('demo');
  });

  it('sends on posts that had been moved to it', () => {
    const once = done(removeSection(some, 'contest', 1, 'demo'));
    const twice = done(removeSection(once, 'demo', 1, 'shop-news'));
    expect(twice.moved).toEqual({ contest: 'shop-news', demo: 'shop-news' });
  });

  it('frees the slugs of one with no posts', () => {
    const once = done(removeSection(some, 'contest', 1, 'demo'));
    const twice = done(removeSection(once, 'demo', 0, ''));
    expect(twice).toEqual({ list: [some.list[0]], moved: {} });
  });

  it('keeps the last one', () => {
    const one = { list: [some.list[0]], moved: {} };
    expect(removeSection(one, 'shop-news', 0, '')).toMatchObject({
      problem: 'last',
    });
    expect(removeSection(some, 'gone', 0, '')).toMatchObject({
      problem: 'missing',
    });
  });
});

describe('countPosts', () => {
  it('counts drafts and live posts, once in each section they are in', () => {
    const moved = done(removeSection(some, 'demo', 1, 'contest'));
    expect(
      countPosts(moved, [
        record({}),
        record({ published: content('contest') }),
        record({ published: content('shop-news') }),
        record({ draft: content('demo') }),
        // None of these is a post anyone would look for
        record({ trashedAt: '2026-12-02T00:00:00.000Z' }),
        record({ kind: 'page' }),
        record({ draft: content('contest', '') }),
      ])
    ).toEqual({ contest: 4, 'shop-news': 1 });
  });
});
