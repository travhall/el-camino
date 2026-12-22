import { describe, it, expect } from 'vitest';
import { docHtml } from '../html';
import type { Block } from '../types';

const PHOTO = 'a'.repeat(32);

const paragraph = (text: string): Block => ({
  type: 'paragraph',
  content: [{ type: 'text', text }],
});

const html = (...content: Block[]) => docHtml({ type: 'doc', content });

describe('docHtml', () => {
  it('writes the text blocks as their elements', () => {
    expect(
      html(
        {
          type: 'heading',
          attrs: { level: 2 },
          content: [{ type: 'text', text: 'Two' }],
        },
        {
          type: 'heading',
          attrs: { level: 3 },
          content: [{ type: 'text', text: 'Three' }],
        },
        paragraph('Words'),
        {
          type: 'bulletList',
          content: [{ type: 'listItem', content: [paragraph('a')] }],
        },
        {
          type: 'orderedList',
          content: [{ type: 'listItem', content: [paragraph('b')] }],
        },
        { type: 'blockquote', content: [paragraph('q')] },
        { type: 'horizontalRule' }
      )
    ).toBe(
      '<h2>Two</h2><h3>Three</h3><p>Words</p><ul><li><p>a</p></li></ul>' +
        '<ol><li><p>b</p></li></ol><blockquote><p>q</p></blockquote><hr>'
    );
  });

  it('escapes what was typed', () => {
    expect(html(paragraph('<img src=x onerror="1">'))).toBe(
      '<p>&lt;img src=x onerror=&quot;1&quot;&gt;</p>'
    );
  });

  it('writes a photo with a resized image, its words escaped', () => {
    expect(
      html({
        type: 'photo',
        attrs: {
          mediaId: PHOTO,
          width: 2000,
          height: 1500,
          alt: '"><script>',
          caption: 'Ty <b>',
        },
      })
    ).toBe(
      `<figure><img src="/.netlify/images?url=%2Fmedia%2F${PHOTO}&amp;w=800&amp;q=80"` +
        ' width="2000" height="1500" alt="&quot;&gt;&lt;script&gt;"' +
        ' loading="lazy"><figcaption>Ty &lt;b&gt;</figcaption></figure>'
    );
  });

  it('links to a video instead of framing it', () => {
    expect(
      html({ type: 'embed', attrs: { provider: 'youtube', id: 'abc123' } })
    ).toBe(
      '<p><a href="https://www.youtube.com/watch?v=abc123" target="_blank"' +
        ' rel="noopener noreferrer">View on YouTube</a></p>'
    );
  });

  it('leaves out uploaded videos and product cards', () => {
    expect(
      html(
        {
          type: 'video',
          attrs: { publicId: 'clips/x', width: 640, height: 360 },
        },
        { type: 'products', attrs: { items: [{ id: 'I', name: 'Deck' }] } }
      )
    ).toBe('');
  });
});
