import { describe, it, expect } from 'vitest';
import { publishProblems } from '../publish';
import type { Block, PostContent } from '../types';

const content = (
  blocks: Block[],
  over: Partial<PostContent> = {}
): PostContent => ({
  title: 'New Decks In',
  doc: { type: 'doc', content: blocks },
  section: 'shop-news',
  event: false,
  featured: false,
  tags: [],
  summary: '',
  cover: { mediaId: 'a'.repeat(32), width: 800, height: 600 },
  ...over,
});

const text = (value: string): Block => ({
  type: 'paragraph',
  content: [{ type: 'text', text: value }],
});

describe('publishProblems', () => {
  it('finds nothing wrong with a titled post that has words and a cover', () => {
    expect(publishProblems(content([text('Come look.')]))).toEqual({
      blocking: [],
      warnings: [],
    });
  });

  it('blocks a title of spaces', () => {
    const problems = publishProblems(content([text('x')], { title: '  ' }));

    expect(problems.blocking).toEqual(['Add a title']);
  });

  it('only warns about a missing cover', () => {
    expect(publishProblems(content([text('x')], { cover: null }))).toEqual({
      blocking: [],
      warnings: ['No cover photo'],
    });
  });

  it.each<[string, Block[]]>([
    ['nothing', []],
    ['an empty paragraph', [{ type: 'paragraph' }]],
    ['spaces and a line break', [text(' \u00a0 '), { type: 'paragraph' }]],
    ['a divider', [{ type: 'horizontalRule' }]],
    [
      'an empty list and quote',
      [
        {
          type: 'bulletList',
          content: [{ type: 'listItem', content: [{ type: 'paragraph' }] }],
        },
        { type: 'blockquote', content: [{ type: 'paragraph' }] },
      ],
    ],
  ])('blocks a body that is %s', (_, blocks) => {
    expect(publishProblems(content(blocks)).blocking).toEqual([
      'Write something first',
    ]);
  });

  it.each<[string, Block]>([
    [
      'a photo',
      {
        type: 'photo',
        attrs: {
          mediaId: 'b'.repeat(32),
          width: 1,
          height: 1,
          alt: '',
          caption: '',
        },
      },
    ],
    [
      'an embed',
      { type: 'embed', attrs: { provider: 'youtube', id: 'abc123' } },
    ],
    [
      'a video',
      { type: 'video', attrs: { publicId: 'v', width: 1, height: 1 } },
    ],
    ['products', { type: 'products', attrs: { items: [] } }],
  ])('accepts a body that is only %s', (_, block) => {
    expect(publishProblems(content([block])).blocking).toEqual([]);
  });

  it('finds words inside a list', () => {
    const list: Block = {
      type: 'orderedList',
      content: [{ type: 'listItem', content: [text('Deck')] }],
    };

    expect(publishProblems(content([list])).blocking).toEqual([]);
  });
});

describe('a body that is only an event', () => {
  it('is something written', () => {
    const event: Block = {
      type: 'event',
      attrs: {
        name: 'Board art night',
        date: '2027-01-09',
        start: '',
        end: '',
        location: '',
        description: '',
        url: '',
        registrationRequired: false,
        photo: null,
      },
    };

    expect(publishProblems(content([event])).blocking).toEqual([]);
  });
});

describe('the cover warning', () => {
  it('is not given when a photo in the post will stand in', () => {
    const post = {
      title: 'A',
      cover: null,
      featured: false,
      doc: {
        type: 'doc',
        content: [
          {
            type: 'photo',
            attrs: {
              mediaId: 'a'.repeat(32),
              width: 1,
              height: 1,
              alt: '',
              caption: '',
            },
          },
        ],
      },
    } as Parameters<typeof publishProblems>[0];

    expect(publishProblems(post).warnings).toEqual([]);
  });
});
