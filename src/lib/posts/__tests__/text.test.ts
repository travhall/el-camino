import { describe, expect, it } from 'vitest';
import { docText, productIds, summaryOf } from '../text';
import type { Block, PostContent, PostDoc } from '../types';

const doc = (...content: Block[]): PostDoc => ({ type: 'doc', content });
const p = (text: string): Block => ({
  type: 'paragraph',
  content: [{ type: 'text', text }],
});
const products = (...ids: string[]): Block => ({
  type: 'products',
  attrs: { items: ids.map((id) => ({ id, name: `Name ${id}` })) },
});
const content = (summary: string, ...blocks: Block[]): PostContent => ({
  title: 'T',
  doc: doc(...blocks),
  section: 'shop-news',
  event: false,
  featured: false,
  tags: [],
  summary,
  cover: null,
});

describe('docText', () => {
  it('is empty for an empty doc', () => {
    expect(docText(doc())).toBe('');
  });

  it('joins inline runs and separates blocks', () => {
    const marked: Block = {
      type: 'paragraph',
      content: [
        { type: 'text', text: 'skate' },
        { type: 'text', text: 'board', marks: [{ type: 'bold' }] },
        { type: 'hardBreak' },
        { type: 'text', text: ' shop ' },
      ],
    };
    expect(docText(doc(marked, { type: 'paragraph' }, p('open')))).toBe(
      'skateboard shop open'
    );
  });

  it('reads headings, lists, quotes, captions and product names', () => {
    const blocks = doc(
      {
        type: 'heading',
        attrs: { level: 2 },
        content: [{ type: 'text', text: 'Head' }],
      },
      {
        type: 'bulletList',
        content: [{ type: 'listItem', content: [p('one')] }],
      },
      { type: 'blockquote', content: [p('two')] },
      { type: 'horizontalRule' },
      {
        type: 'photo',
        attrs: {
          mediaId: 'a'.repeat(32),
          width: 1,
          height: 1,
          alt: 'not shown',
          caption: 'Cap',
        },
      },
      { type: 'embed', attrs: { provider: 'youtube', id: 'abc' } },
      { type: 'video', attrs: { publicId: 'v', width: 1, height: 1 } },
      products('A')
    );
    expect(docText(blocks)).toBe('Head one two Cap Name A');
  });

  it('finds an event by its name and what is said about it', () => {
    const event: Block = {
      type: 'event',
      attrs: {
        name: 'Board art night',
        date: '2027-01-09',
        start: '',
        end: '',
        location: 'Somewhere else',
        description: 'Paint a deck.\nBring a friend.',
        url: 'https://example.com/signup',
        registrationRequired: false,
        photo: null,
      },
    };
    expect(docText(doc(p('Before'), event))).toBe(
      'Before Board art night Paint a deck. Bring a friend.'
    );
  });
});

describe('summaryOf', () => {
  it('returns the written summary', () => {
    expect(summaryOf(content('Mine', p('Body')))).toBe('Mine');
  });

  it('falls back to the first non-empty paragraph', () => {
    const heading: Block = {
      type: 'heading',
      attrs: { level: 2 },
      content: [{ type: 'text', text: 'Head' }],
    };
    expect(
      summaryOf(content('  ', heading, p('  '), p('First'), p('Second')))
    ).toBe('First');
  });

  it('finds a paragraph inside a list', () => {
    const list: Block = {
      type: 'bulletList',
      content: [{ type: 'listItem', content: [p('In list')] }],
    };
    expect(summaryOf(content('', list, p('Later')))).toBe('In list');
  });

  it('is empty when there is no paragraph', () => {
    expect(summaryOf(content('', products('A')))).toBe('');
  });

  it('cuts at a word boundary within 160 characters', () => {
    const words = 'word '.repeat(60);
    const summary = summaryOf(content('', p(words)));
    expect(summary).toBe('word '.repeat(32).trim());
    expect(summary.length).toBeLessThanOrEqual(160);
  });

  it('keeps a word that ends exactly at 160', () => {
    const text = `${'a'.repeat(160)} tail`;
    expect(summaryOf(content('', p(text)))).toBe('a'.repeat(160));
  });

  it('cuts a single long word without splitting a surrogate pair', () => {
    expect(summaryOf(content('', p('a'.repeat(200))))).toBe('a'.repeat(160));
    expect(summaryOf(content('', p(`${'a'.repeat(159)}😀b`)))).toBe(
      'a'.repeat(159)
    );
  });
});

describe('productIds', () => {
  it('lists each id once, in document order, including nested blocks', () => {
    expect(
      productIds(
        doc(
          { type: 'blockquote', content: [products('B')] },
          p('x'),
          products('A', 'B'),
          {
            type: 'orderedList',
            content: [{ type: 'listItem', content: [products('C')] }],
          }
        )
      )
    ).toEqual(['B', 'A', 'C']);
  });

  it('is empty without products', () => {
    expect(productIds(doc(p('x')))).toEqual([]);
  });
});
