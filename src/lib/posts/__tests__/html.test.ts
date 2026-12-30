import { describe, it, expect, afterEach, vi } from 'vitest';
import { docHtml } from '../html';
import type { Block } from '../types';

const PHOTO = 'a'.repeat(32);

const paragraph = (text: string): Block => ({
  type: 'paragraph',
  content: [{ type: 'text', text }],
});

const html = (...content: Block[]) => docHtml({ type: 'doc', content });

afterEach(() => {
  vi.unstubAllEnvs();
});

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

  it('leaves out product cards', () => {
    expect(
      html({ type: 'products', attrs: { items: [{ id: 'I', name: 'Deck' }] } })
    ).toBe('');
  });

  const clip: Block = {
    type: 'video',
    attrs: { publicId: 'posts/x', width: 640, height: 360 },
  };

  it('links to an uploaded video', () => {
    vi.stubEnv('CLOUDINARY_CLOUD_NAME', 'demo');
    vi.stubEnv('CLOUDINARY_API_KEY', 'key');
    vi.stubEnv('CLOUDINARY_API_SECRET', 'shhh');

    expect(html(clip)).toBe(
      '<p><a href="https://res.cloudinary.com/demo/video/private/' +
        'c_limit,w_1280,h_1280/vc_h264,q_auto/posts/x.mp4" target="_blank"' +
        ' rel="noopener noreferrer">Watch the video</a></p>'
    );
  });

  it('leaves out an uploaded video without Cloudinary', () => {
    vi.stubEnv('CLOUDINARY_CLOUD_NAME', '');

    expect(html(clip)).toBe('');
  });
});

describe('docHtml events', () => {
  const event = (over: Partial<Extract<Block, { type: 'event' }>['attrs']>) =>
    html({
      type: 'event',
      attrs: {
        name: 'Art <night>',
        date: '2999-01-09',
        start: '14:00',
        end: '',
        location: 'The "shop"',
        description: 'Paint & skate',
        url: 'https://example.com/a?b=1&c=2',
        registrationRequired: true,
        photo: null,
        ...over,
      },
    });

  it('writes the words and the sign-up link, escaped', () => {
    expect(event({})).toBe(
      '<h3>Art &lt;night&gt;</h3><p>Wednesday, January 9, 2999, 2:00 PM</p>' +
        '<p>The &quot;shop&quot;</p><p>Paint &amp; skate</p>' +
        '<p>Registration required</p>' +
        '<p><a href="https://example.com/a?b=1&amp;c=2" target="_blank"' +
        ' rel="noopener noreferrer">Sign up</a></p>'
    );
  });

  it('says a past event has passed, and drops the link', () => {
    const past = event({ date: '2000-01-01' });

    expect(past).toContain('<p>This event has passed</p>');
    expect(past).not.toContain('href');
    expect(past).not.toContain('Registration');
  });
});

it('writes the name under a quote, escaped', () => {
  expect(
    html({
      type: 'blockquote',
      attrs: { cite: 'Ty & <co>' },
      content: [paragraph('Skate.')],
    })
  ).toBe(
    '<blockquote><p>Skate.</p><cite>Ty &amp; &lt;co&gt;</cite></blockquote>'
  );
});
