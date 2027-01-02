import { describe, expect, it } from 'vitest';
import { parsePostContent } from '../validate';

const base = {
  title: 'T',
  section: 'shop-news',
  event: false,
  featured: false,
  tags: [],
  summary: '',
  cover: null,
  doc: { type: 'doc', content: [] },
};
const withBlocks = (content: unknown) => ({
  ...base,
  doc: { type: 'doc', content },
});
const withBlock = (b: unknown) => withBlocks([b]);
const paragraph = (...content: unknown[]) => ({ type: 'paragraph', content });
const text = (t: string, marks?: unknown) => ({ type: 'text', text: t, marks });
const link = (href: unknown) =>
  withBlock(
    paragraph(text('x', [{ type: 'link', attrs: { href } as object }]))
  );
const mediaId = 'a'.repeat(32);

function parsed(input: unknown) {
  const result = parsePostContent(input);
  if (!result.ok) throw new Error(result.error);
  return result.content;
}
const rejects = (input: unknown) => {
  const result = parsePostContent(input);
  expect(result.ok).toBe(false);
  if (!result.ok) expect(result.error).not.toBe('');
};

/** A paragraph wrapped in `depth` blockquotes. */
function nested(depth: number): unknown {
  let block: unknown = { type: 'paragraph' };
  for (let i = 0; i < depth; i++) {
    block = { type: 'blockquote', content: [block] };
  }
  return block;
}

describe('parsePostContent', () => {
  it.each([
    'shop-news',
    'classic-vid',
    'community',
    'contest',
    'demo',
    'el-camino',
    'industry-news',
    'new-product',
    'skate-camp',
    'skate-history',
    'skate-jam',
    'skate-lessons',
    'one-added-since',
  ])('accepts the section %s', (section) => {
    expect(parsed({ ...base, section }).section).toBe(section);
  });

  it('accepts an empty draft', () => {
    expect(parsed(base)).toEqual(base);
  });

  it('round-trips every block, mark and field', () => {
    const full = {
      title: 'Deck drop',
      section: 'classic-vid',
      event: true,
      featured: true,
      tags: [{ name: 'New Wheels', slug: 'new-wheels' }],
      summary: 'Short.',
      cover: { mediaId, width: 2000, height: 1500 },
      doc: {
        type: 'doc',
        content: [
          paragraph(
            text('bold', [{ type: 'bold' }, { type: 'italic' }]),
            { type: 'hardBreak' },
            {
              type: 'text',
              text: 'link',
              marks: [{ type: 'link', attrs: { href: '/shop/all' } }],
            }
          ),
          { type: 'paragraph' },
          { type: 'heading', attrs: { level: 2 }, content: [text('Two')] },
          { type: 'heading', attrs: { level: 3 } },
          {
            type: 'bulletList',
            content: [{ type: 'listItem', content: [paragraph(text('a'))] }],
          },
          {
            type: 'orderedList',
            content: [{ type: 'listItem', content: [paragraph(text('b'))] }],
          },
          { type: 'blockquote', content: [paragraph(text('q'))] },
          { type: 'horizontalRule' },
          {
            type: 'photo',
            attrs: {
              mediaId,
              width: 800,
              height: 600,
              alt: 'A deck',
              caption: 'New',
            },
          },
          { type: 'embed', attrs: { provider: 'youtube', id: 'dQw4w9WgXcQ' } },
          {
            type: 'embed',
            attrs: { provider: 'vimeo', id: '123', hash: 'abc123de' },
          },
          {
            type: 'embed',
            attrs: { provider: 'instagram', id: 'reel-C_x-1' },
          },
          { type: 'embed', attrs: { provider: 'tiktok', id: '7212345' } },
          {
            type: 'video',
            attrs: { publicId: 'posts/clip_1', width: 1080, height: 1920 },
          },
          {
            type: 'products',
            attrs: {
              items: [{ id: '2TZJ4QK5ZV3Y7N8M9P0Q1R2S', name: 'Deck' }],
            },
          },
        ],
      },
    };
    expect(parsed(full)).toStrictEqual(JSON.parse(JSON.stringify(full)));
  });

  it.each([
    'javascript:alert(1)',
    'JavaScript:alert(1)',
    'data:text/html,x',
    'vbscript:x',
    '//evil.test',
    '/\\evil.test',
    '/\t/evil.test',
    '/\n/evil.test',
    ' https://a.test',
    '\u00a0https://a.test',
    ' javascript:alert(1)',
    '\tjavascript:alert(1)',
    '\u0000javascript:alert(1)',
    'java\nscript:alert(1)',
    'https://a.test/\r\n',
    '\\\\evil.test',
    'http:evil.test',
    'evil.test',
    '',
  ])('rejects link %j', (href) => rejects(link(href)));

  it.each([
    'https://a.test',
    'http://a.test/x?y=1#z',
    'HTTPS://a.test',
    'mailto:a@b.test',
    '/shop/all',
    '/',
  ])('accepts link %j', (href) => {
    expect(parsePostContent(link(href)).ok).toBe(true);
  });

  it('rejects a link that is too long or not a string', () => {
    rejects(link(`https://a.test/${'a'.repeat(2048)}`));
    rejects(link(1));
    rejects(link(undefined));
    rejects(withBlock(paragraph(text('x', [{ type: 'link' }]))));
  });

  it('drops unknown attributes, keys and empty text', () => {
    const content = parsed({
      ...base,
      extra: 1,
      tags: [{ name: 'A', slug: 'a', id: 9 }],
      cover: { mediaId, width: 1, height: 1, url: 'https://evil.test' },
      doc: {
        type: 'doc',
        onload: 'x',
        content: [
          {
            type: 'paragraph',
            attrs: { style: 'x' },
            content: [
              { ...text('a', []), onclick: 'x' },
              text(''),
              {
                type: 'text',
                text: 'b',
                marks: [
                  {
                    type: 'link',
                    attrs: {
                      href: '/a',
                      target: '_self',
                      class: 'x',
                    },
                  },
                  { type: 'bold', attrs: { style: 'x' } },
                  { type: 'bold' },
                ],
              },
            ],
          },
          { type: 'paragraph', content: [] },
          {
            type: 'orderedList',
            attrs: { start: 4 },
            content: [{ type: 'listItem', content: [], class: 'x' }],
          },
          {
            type: 'embed',
            attrs: {
              provider: 'youtube',
              id: 'abc',
              hash: null,
              src: 'https://evil.test',
            },
          },
        ],
      },
    });
    expect(content).toStrictEqual({
      ...base,
      tags: [{ name: 'A', slug: 'a' }],
      cover: { mediaId, width: 1, height: 1 },
      doc: {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              { type: 'text', text: 'a' },
              {
                type: 'text',
                text: 'b',
                marks: [
                  { type: 'link', attrs: { href: '/a' } },
                  { type: 'bold' },
                ],
              },
            ],
          },
          { type: 'paragraph' },
          {
            type: 'orderedList',
            content: [{ type: 'listItem', content: [] }],
          },
          { type: 'embed', attrs: { provider: 'youtube', id: 'abc' } },
        ],
      },
    });
  });

  it('does not copy prototype keys from parsed JSON', () => {
    const input = JSON.parse(
      JSON.stringify(base).replace('{', '{"__proto__":{"polluted":true},')
    );
    expect(parsed(input)).not.toHaveProperty('polluted');
  });

  it.each([null, undefined, 'x', 1, true, [], () => 0])(
    'rejects non-object input %s',
    (input) => rejects(input)
  );

  it.each<[string, unknown]>([
    ['title', 1],
    ['title', undefined],
    ['section', undefined],
    ['section', ''],
    ['section', 'Shop News'],
    ['section', '../x'],
    ['event', 'true'],
    ['featured', 0],
    ['summary', null],
    ['summary', 'a'.repeat(1001)],
    ['tags', {}],
    ['tags', ['a']],
    ['tags', [{ name: '', slug: 'a' }]],
    ['tags', [{ name: 'a', slug: '' }]],
    ['tags', [{ name: 'a', slug: 'a/b' }]],
    ['tags', [{ name: 'a', slug: '..' }]],
    ['tags', Array(51).fill({ name: 'a', slug: 'a' })],
    ['cover', undefined],
    ['cover', 'x'],
    ['cover', { mediaId: 'A'.repeat(32), width: 1, height: 1 }],
    ['cover', { mediaId, width: 0, height: 1 }],
    ['cover', { mediaId, width: 1.5, height: 1 }],
    ['cover', { mediaId, width: 1, height: '1' }],
    ['cover', { mediaId, width: 1, height: Infinity }],
    ['doc', null],
    ['doc', []],
    ['doc', { type: 'paragraph', content: [] }],
    ['doc', { type: 'doc' }],
    ['doc', { type: 'doc', content: 'x' }],
  ])('rejects a bad %s: %j', (key, value) => {
    rejects({ ...base, [key]: value });
  });

  it.each(['new-wheels', 'caf%c3%a9', 'café', 'a_1'])(
    'accepts tag slug %s',
    (slug) => {
      expect(
        parsePostContent({ ...base, tags: [{ name: 'a', slug }] }).ok
      ).toBe(true);
    }
  );

  it.each<[string, unknown]>([
    ['an unknown block', { type: 'iframe' }],
    ['a block that is not an object', 'paragraph'],
    ['a null block', null],
    ['a bare list item', { type: 'listItem', content: [] }],
    ['a heading level 1', { type: 'heading', attrs: { level: 1 } }],
    ['a heading level "2"', { type: 'heading', attrs: { level: '2' } }],
    ['a heading without attrs', { type: 'heading' }],
    ['non-array inline content', { type: 'paragraph', content: 'x' }],
    ['an unknown inline node', paragraph({ type: 'image' })],
    ['non-string text', paragraph({ type: 'text', text: 1 })],
    ['non-array marks', paragraph(text('a', 'bold'))],
    ['an unknown mark', paragraph(text('a', [{ type: 'code' }]))],
    ['too many marks', paragraph(text('a', Array(4).fill({ type: 'bold' })))],
    ['a list without content', { type: 'bulletList' }],
    ['a list of paragraphs', { type: 'bulletList', content: [paragraph()] }],
    ['a quote without content', { type: 'blockquote' }],
  ])('rejects %s', (_name, block) => rejects(withBlock(block)));

  const photo = {
    mediaId,
    width: 1,
    height: 1,
    alt: '',
    caption: '',
  };
  it.each<[string, object]>([
    ['mediaId', { mediaId: '../secret' }],
    ['width', { width: -1 }],
    ['height', { height: undefined }],
    ['alt', { alt: undefined }],
    ['caption', { caption: 1 }],
    ['caption length', { caption: 'a'.repeat(1001) }],
  ])('rejects a photo with a bad %s', (_name, bad) => {
    rejects(withBlock({ type: 'photo', attrs: { ...photo, ...bad } }));
  });

  it.each<[string, object]>([
    ['a slash in the id', { id: 'a/b' }],
    ['an empty id', { id: '' }],
    ['a long id', { id: 'a'.repeat(65) }],
    ['an unknown provider', { provider: 'evil' }],
    ['a short hash', { hash: 'abc' }],
    ['a non-hex hash', { hash: 'zzzzzz' }],
    ['a numeric hash', { hash: 123456 }],
    ['a numeric id', { id: 123 }],
    ['an Instagram id with no kind', { provider: 'instagram', id: 'C1a_b-2' }],
    ['an unknown Instagram kind', { provider: 'instagram', id: 'tv-x' }],
    ['an Instagram id with no code', { provider: 'instagram', id: 'p-' }],
  ])('rejects an embed with %s', (_name, bad) => {
    rejects(
      withBlock({
        type: 'embed',
        attrs: { provider: 'youtube', id: 'abc', ...bad },
      })
    );
  });

  it.each(['a/../b', '..', 'a b', 'a.mp4', '', 'a'.repeat(201)])(
    'rejects video publicId %j',
    (publicId) => {
      rejects(
        withBlock({
          type: 'video',
          attrs: { publicId, width: 1, height: 1 },
        })
      );
    }
  );

  it.each<[string, unknown]>([
    ['no items array', undefined],
    ['a string item', ['x']],
    ['a bad id', [{ id: 'a/b', name: 'n' }]],
    ['no name', [{ id: 'a' }]],
    ['51 items', Array(51).fill({ id: 'a', name: 'n' })],
  ])('rejects products with %s', (_name, items) => {
    rejects(withBlock({ type: 'products', attrs: { items } }));
  });

  it('rejects more than 2000 blocks', () => {
    const rule = { type: 'horizontalRule' };
    expect(parsePostContent(withBlocks(Array(2000).fill(rule))).ok).toBe(true);
    rejects(withBlocks(Array(2001).fill(rule)));
  });

  it('counts nested blocks and list items towards the limit', () => {
    const item = { type: 'listItem', content: [{ type: 'paragraph' }] };
    rejects(withBlock({ type: 'bulletList', content: Array(1000).fill(item) }));
  });

  it('rejects a 301-character title', () => {
    expect(parsePostContent({ ...base, title: 'a'.repeat(300) }).ok).toBe(true);
    rejects({ ...base, title: 'a'.repeat(301) });
  });

  it('rejects too much text or too many inline nodes', () => {
    rejects(withBlock(paragraph(text('a'.repeat(200_001)))));
    const half = paragraph(text('a'.repeat(100_001)));
    rejects(withBlocks([half, half]));
    rejects(withBlock(paragraph(...Array(20_001).fill(text('a')))));
  });

  it('rejects deep nesting without overflowing the stack', () => {
    expect(parsePostContent(withBlock(nested(10))).ok).toBe(true);
    rejects(withBlock(nested(100_000)));
  });

  it('rejects a self-referencing tree', () => {
    const block = { type: 'blockquote', content: [] as unknown[] };
    block.content.push(block);
    rejects(withBlock(block));
  });
});

describe('how a Products block is laid out', () => {
  const block = (style?: unknown) =>
    withBlock({
      type: 'products',
      attrs: {
        items: [{ id: 'A', name: 'A' }],
        ...(style !== undefined && { style }),
      },
    });
  const kept = (style?: unknown) => {
    const parsed = parsePostContent(block(style));
    if (!parsed.ok) throw new Error('refused');
    return parsed.content.doc.content.at(-1)!;
  };

  it.each(['swipe', 'list'])('keeps %s', (style) => {
    expect(kept(style)).toMatchObject({ attrs: { style } });
  });

  // The editor writes null for an attribute that is not set.
  it.each([undefined, null])(
    'says nothing for %s, which is the grid',
    (style) => {
      expect(kept(style)).not.toHaveProperty('attrs.style');
    }
  );

  it('refuses one it does not know', () => {
    rejects(block('carousel'));
  });
});

describe('an event', () => {
  const attrs = {
    name: 'Board art night',
    date: '2027-01-09',
    start: '14:00',
    end: '18:00',
    location: 'El Camino Skate Shop',
    description: 'Paint a deck.\nBring a friend.',
    url: 'https://example.com/signup',
    registrationRequired: true,
    photo: { mediaId, width: 1200, height: 800 },
  };
  const event = (over: Record<string, unknown> = {}) =>
    withBlock({ type: 'event', attrs: { ...attrs, ...over } });
  const kept = (over: Record<string, unknown>) =>
    parsed(event(over)).doc.content[0];

  it('round-trips', () => {
    expect(parsed(event())).toEqual(event());
  });

  it('may have only a name and a date', () => {
    const bare = {
      start: '',
      end: '',
      location: '',
      description: '',
      url: '',
      registrationRequired: false,
      photo: null,
    };
    expect(kept(bare)).toEqual({
      type: 'event',
      attrs: { name: attrs.name, date: attrs.date, ...bare },
    });
  });

  it('keeps nothing it does not name', () => {
    expect(kept({ onclick: 'x', address: '1 Main St' })).toEqual({
      type: 'event',
      attrs,
    });
  });

  it.each<[string, Record<string, unknown>]>([
    ['an empty name', { name: '' }],
    ['a name of spaces', { name: '   ' }],
    ['a name too long', { name: 'x'.repeat(201) }],
    ['a date that does not exist', { date: '2027-02-30' }],
    ['no date', { date: '' }],
    ['an hour that does not exist', { start: '25:00' }],
    ['an end that is not a time', { end: 'late' }],
    ['an end without a start', { start: '' }],
    ['a location too long', { location: 'x'.repeat(201) }],
    ['a description too long', { description: 'x'.repeat(1001) }],
    ['a script link', { url: 'javascript:alert(1)' }],
    ['a link to another host in disguise', { url: '//example.com' }],
    [
      'a registration setting that is not yes or no',
      { registrationRequired: 'yes' },
    ],
    [
      'a photo from elsewhere',
      { photo: { mediaId: '../x', width: 1, height: 1 } },
    ],
    ['a missing photo setting', { photo: undefined }],
  ])('refuses %s', (_, over) => {
    rejects(event(over));
  });
});

describe('a quote with a name', () => {
  const quoted = (cite: unknown) =>
    withBlock({
      type: 'blockquote',
      attrs: { cite },
      content: [paragraph(text('Skate.'))],
    });
  const attrsOf = (input: unknown) =>
    (parsed(input).doc.content[0] as { attrs?: unknown }).attrs;

  it('keeps the name, trimmed', () => {
    expect(attrsOf(quoted('  Tyler '))).toEqual({ cite: 'Tyler' });
  });

  it('keeps nothing for a blank name', () => {
    expect(attrsOf(quoted('  '))).toBeUndefined();
  });

  it('refuses a name that is not short text', () => {
    expect(parsePostContent(quoted(7)).ok).toBe(false);
    expect(parsePostContent(quoted('x'.repeat(81))).ok).toBe(false);
  });
});
