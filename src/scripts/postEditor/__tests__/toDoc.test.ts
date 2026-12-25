// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import type { Editor } from '@tiptap/core';
import type { Block, Inline, PostContent, PostDoc } from '@/lib/posts/types';
import { parsePostContent } from '@/lib/posts/validate';
import { createEditor } from '../index';
import { toDoc } from '../toDoc';

const MEDIA = 'a'.repeat(32);

const text = (value: string, ...marks: string[]): Inline => ({
  type: 'text',
  text: value,
  ...(marks.length && {
    marks: marks.map((type) => ({ type }) as { type: 'bold' }),
  }),
});
const linked = (value: string, href: string): Inline => ({
  type: 'text',
  text: value,
  marks: [{ type: 'link', attrs: { href } }],
});
const paragraph = (...content: Inline[]): Block => ({
  type: 'paragraph',
  content,
});
const photo: Block = {
  type: 'photo',
  attrs: {
    mediaId: MEDIA,
    width: 1200,
    height: 800,
    alt: 'A "deck" <on> the wall',
    caption: 'New & in',
  },
};

/** One of everything the validator accepts, as the importer can write it. */
const everything: Block[] = [
  photo,
  paragraph(
    text('Plain '),
    text('bold', 'bold'),
    text(' both ', 'bold', 'italic'),
    linked('out', 'https://example.com/a?b=1&c=2'),
    { type: 'hardBreak' },
    linked('in', '/shop/all'),
    text(' '),
    linked('mail', 'mailto:shop@example.com')
  ),
  { type: 'heading', attrs: { level: 2 }, content: [text('Two')] },
  { type: 'heading', attrs: { level: 3 }, content: [text('Three')] },
  { type: 'paragraph' },
  {
    type: 'bulletList',
    content: [
      {
        type: 'listItem',
        content: [
          paragraph(text('first')),
          {
            type: 'orderedList',
            content: [
              { type: 'listItem', content: [paragraph(text('nested'))] },
            ],
          },
        ],
      },
      // WordPress lists can hold an item with no paragraph of its own.
      { type: 'listItem', content: [photo] },
    ],
  },
  {
    type: 'orderedList',
    content: [{ type: 'listItem', content: [paragraph(text('one'))] }],
  },
  {
    type: 'blockquote',
    content: [
      paragraph(text('quoted')),
      { type: 'embed', attrs: { provider: 'youtube', id: 'dQw4w9WgXcQ' } },
    ],
  },
  { type: 'horizontalRule' },
  {
    type: 'embed',
    attrs: { provider: 'vimeo', id: '12345', hash: 'abcdef1234' },
  },
  { type: 'embed', attrs: { provider: 'instagram', id: 'reel-Ab_1' } },
  { type: 'embed', attrs: { provider: 'tiktok', id: '7300000000000000000' } },
  {
    type: 'video',
    attrs: { publicId: 'posts/clip-1', width: 1920, height: 1080 },
  },
  {
    type: 'products',
    attrs: {
      items: [
        { id: 'ITEM_1', name: 'Deck "8.25"' },
        { id: 'ITEM_2', name: 'Trucks' },
      ],
    },
  },
  {
    type: 'event',
    attrs: {
      name: 'Art "night" <3',
      date: '2027-01-09',
      start: '14:00',
      end: '18:00',
      location: 'El Camino Skate Shop',
      description: 'Paint.\nSkate.',
      url: 'https://example.com/a?b=1&c=2',
      registrationRequired: true,
      photo: { mediaId: MEDIA, width: 1200, height: 800 },
    },
  },
  {
    type: 'event',
    attrs: {
      name: 'Bare',
      date: '2027-02-01',
      start: '',
      end: '',
      location: '',
      description: '',
      url: '',
      registrationRequired: false,
      photo: null,
    },
  },
];

const doc = (...content: Block[]): PostDoc => ({ type: 'doc', content });

const content = (value: PostDoc): PostContent => ({
  title: 'A post',
  doc: value,
  section: 'shop-news',
  event: false,
  featured: false,
  tags: [],
  summary: '',
  cover: null,
});

let editors: Editor[] = [];

function open(value: PostDoc, onChange = vi.fn<(doc: PostDoc) => void>()) {
  const el = document.createElement('div');
  document.body.append(el);
  const editor = createEditor(el, value, onChange);
  editors.push(editor);
  return { editor, onChange };
}

// A Products block asks for its cards' details; these tests are not about that.
beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('{"ok":false}'))
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  editors.forEach((editor) => editor.destroy());
  editors = [];
  document.body.innerHTML = '';
});

describe('opening and saving a post', () => {
  it('starts from a document the validator accepts', () => {
    expect(parsePostContent(content(doc(...everything)))).toEqual({
      ok: true,
      content: content(doc(...everything)),
    });
  });

  it('keeps every block, mark and setting', () => {
    const { editor } = open(doc(...everything));

    expect(toDoc(editor.getJSON())).toEqual(doc(...everything));
    // A document the editor's own rules refuse would be rewritten on an edit.
    expect(() => editor.state.doc.check()).not.toThrow();
  });

  // The editor adds an empty line after a last block that cannot be typed in.
  it.each(
    everything
      .filter((block) => !(block.type === 'paragraph' && !block.content))
      .map((block, at) => [block.type, at, block] as const)
  )('adds nothing when the post ends with %s (%i)', (_type, _at, block) => {
    const value = doc(paragraph(text('Before')), block);
    const { editor } = open(value);

    editor.commands.setTextSelection(1);

    expect(toDoc(editor.getJSON())).toEqual(value);
  });

  it('changes only what was typed', () => {
    const { editor, onChange } = open(doc(...everything));

    editor.commands.insertContentAt(
      editor.state.doc.firstChild!.nodeSize + 1,
      'So '
    );

    const [, second, ...rest] = everything;
    expect(second.type).toBe('paragraph');
    const next = onChange.mock.lastCall![0];
    expect(next).toEqual(
      doc(
        everything[0],
        paragraph(
          text('So Plain '),
          ...(second as { content: Inline[] }).content.slice(1)
        ),
        ...rest
      )
    );
    expect(parsePostContent(content(next)).ok).toBe(true);
  });

  it('keeps every block through copy and paste', () => {
    const { editor } = open(doc(...everything));

    const { editor: pasted } = open(doc({ type: 'paragraph' }));
    pasted.commands.setContent(editor.getHTML());

    expect(toDoc(pasted.getJSON())).toEqual(doc(...everything));
  });

  it('keeps an empty post as one empty line', () => {
    const { editor } = open(doc({ type: 'paragraph' }));

    expect(toDoc(editor.getJSON())).toEqual(doc({ type: 'paragraph' }));
  });
});

describe('what the editor will not take', () => {
  it('drops pasted formatting outside the list', () => {
    const { editor } = open(doc({ type: 'paragraph' }));

    editor.commands.setContent(
      '<h1>Big</h1><p style="text-align:center"><u>u</u> <s>s</s> <code>c</code></p>' +
        '<pre>pre</pre><table><tr><td>cell</td></tr></table><img src="https://example.com/a.png">'
    );

    const next = toDoc(editor.getJSON());
    expect(parsePostContent(content(next)).ok).toBe(true);
    const types = next.content.map((block) => block.type);
    expect(types.filter((type) => type !== 'paragraph')).toEqual([]);
    expect(JSON.stringify(next)).not.toContain('marks');
  });

  it.each(['javascript:alert(1)', 'page.html', 'tel:123', 'ftp://x', '//evil'])(
    'drops a pasted link to %s',
    (href) => {
      const { editor } = open(doc({ type: 'paragraph' }));

      editor.commands.setContent(`<p><a href="${href}">x</a></p>`);

      expect(toDoc(editor.getJSON())).toEqual(doc(paragraph(text('x'))));
    }
  );

  it.each([
    '<div data-post-block="photo" data-attrs="not json">x</div>',
    '<div data-post-block="photo" data-attrs=\'{"mediaId":"../x"}\'>x</div>',
    '<div data-post-block="embed">x</div>',
  ])('does not make a block from %s', (html) => {
    const { editor } = open(doc({ type: 'paragraph' }));

    editor.commands.setContent(html);

    const next = toDoc(editor.getJSON());
    expect(next.content.map((block) => block.type)).toEqual(['paragraph']);
  });
});

describe('toDoc', () => {
  it('keeps only the attributes the store names', () => {
    const result = toDoc({
      type: 'doc',
      content: [
        {
          type: 'orderedList',
          attrs: { start: 1, type: null },
          content: [
            {
              type: 'listItem',
              content: [
                {
                  type: 'paragraph',
                  attrs: { textAlign: null },
                  content: [
                    {
                      type: 'text',
                      text: 'a',
                      marks: [
                        {
                          type: 'link',
                          attrs: {
                            href: 'https://example.com',
                            target: '_blank',
                            rel: 'x',
                            class: null,
                            title: null,
                          },
                        },
                        { type: 'code' },
                      ],
                    },
                    { type: 'hardBreak', marks: [{ type: 'bold' }] },
                    { type: 'text', text: 'b' },
                  ],
                },
              ],
            },
          ],
        },
        {
          type: 'embed',
          attrs: { provider: 'youtube', id: 'abc', hash: null },
        },
        {
          type: 'video',
          attrs: { publicId: 'v', width: 1, height: 2, poster: 'x' },
        },
      ],
    });

    expect(result).toStrictEqual(
      doc(
        {
          type: 'orderedList',
          content: [
            {
              type: 'listItem',
              content: [
                paragraph(
                  linked('a', 'https://example.com'),
                  { type: 'hardBreak' },
                  text('b')
                ),
              ],
            },
          ],
        },
        { type: 'embed', attrs: { provider: 'youtube', id: 'abc' } },
        { type: 'video', attrs: { publicId: 'v', width: 1, height: 2 } }
      )
    );
  });
});

describe('a photo that has not arrived', () => {
  const waiting = { type: 'photo', attrs: { mediaId: null, upload: 'u1' } };
  const line = {
    type: 'paragraph',
    content: [{ type: 'text', text: 'Body' }],
  };
  const doc = (...content: object[]) => toDoc({ type: 'doc', content }).content;

  it('is never written, nor the empty line after it', () => {
    expect(doc(line, waiting, { type: 'paragraph' })).toEqual([line]);
    expect(doc(waiting, line)).toEqual([line]);
  });

  it('leaves a list item or quote it was alone in with an empty line', () => {
    expect(doc({ type: 'blockquote', content: [waiting] }, line)).toEqual([
      { type: 'blockquote', content: [{ type: 'paragraph' }] },
      line,
    ]);
  });
});
