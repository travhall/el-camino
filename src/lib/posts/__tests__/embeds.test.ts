import { describe, it, expect } from 'vitest';
import { embedFrame, parseEmbedUrl } from '../embeds';
import { parsePostContent } from '../validate';

const YT = {
  provider: 'youtube',
  id: 'dQw4w9WgXcQ',
  src: 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
} as const;

const VIMEO = {
  provider: 'vimeo',
  id: '123',
  hash: undefined,
  src: 'https://player.vimeo.com/video/123',
} as const;

const UNLISTED = {
  provider: 'vimeo',
  id: '123',
  hash: 'abc123de',
  src: 'https://player.vimeo.com/video/123?h=abc123de',
} as const;

const POST = {
  provider: 'instagram',
  id: 'p-C1a_b-2',
  src: 'https://www.instagram.com/p/C1a_b-2/embed/',
} as const;

const REEL = {
  provider: 'instagram',
  id: 'reel-C1a_b-2',
  src: 'https://www.instagram.com/reel/C1a_b-2/embed/',
} as const;

const TIKTOK = {
  provider: 'tiktok',
  id: '7234567890123456789',
  src: 'https://www.tiktok.com/player/v1/7234567890123456789',
} as const;

const LINKS: [
  string,
  { provider: string; id: string; hash?: string; src: string },
][] = [
  ['youtu.be/dQw4w9WgXcQ?si=x', YT],
  ['youtube.com/watch?v=dQw4w9WgXcQ&t=3', YT],
  ['youtube.com/shorts/dQw4w9WgXcQ', YT],
  ['youtube.com/embed/dQw4w9WgXcQ', YT],
  ['https://youtu.be/dQw4w9WgXcQ', YT],
  ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', YT],
  ['http://m.youtube.com/watch?v=dQw4w9WgXcQ', YT],
  ['  https://WWW.YouTube.com/shorts/dQw4w9WgXcQ/  ', YT],
  ['vimeo.com/123', VIMEO],
  ['https://www.vimeo.com/123?share=copy', VIMEO],
  ['vimeo.com/123/abc123de', UNLISTED],
  ['https://vimeo.com/123?h=abc123de', UNLISTED],
  ['player.vimeo.com/video/123?h=abc123de', UNLISTED],
  ['https://player.vimeo.com/video/123', VIMEO],
  ['instagram.com/p/C1a_b-2/', POST],
  ['https://www.instagram.com/p/C1a_b-2/?igsh=x&img_index=1', POST],
  ['instagram.com/reel/C1a_b-2/', REEL],
  ['https://www.instagram.com/reel/C1a_b-2', REEL],
  ['tiktok.com/@user/video/7234567890123456789', TIKTOK],
  [
    'https://www.tiktok.com/@el.camino_1/video/7234567890123456789?lang=en',
    TIKTOK,
  ],
];

const NOT_EMBEDS = [
  'vm.tiktok.com/x',
  'youtube.com/@channel',
  'instagram.com/username',
  'https://evil.test/?u=youtu.be/dQw4w9WgXcQ',
  // lookalike hosts
  'https://youtube.com.evil.test/watch?v=dQw4w9WgXcQ',
  'https://notyoutube.com/watch?v=dQw4w9WgXcQ',
  'https://youtube.com@evil.test/watch?v=dQw4w9WgXcQ',
  // other schemes
  'javascript://youtu.be/dQw4w9WgXcQ',
  'ftp://youtu.be/dQw4w9WgXcQ',
  // not a video
  '',
  'just some words',
  'https://',
  'youtube.com/watch',
  'youtube.com/watch?v=',
  'youtube.com/watch?v=a%22b',
  `youtu.be/${'a'.repeat(65)}`,
  'youtu.be/dQw4w9WgXcQ/more',
  'vimeo.com/channels',
  'vimeo.com/123/settings',
  'player.vimeo.com/video/123?h=NOPE',
  `instagram.com/reel/${'a'.repeat(60)}/`,
  'tiktok.com/@user/video/abc',
  'tiktok.com/user/video/123',
  // A link with other words is text. `new URL` would take these: it keeps
  // spaces in a query and drops line breaks.
  'https://youtu.be/dQw4w9WgXcQ?si=x watch this',
  'https://youtu.be/dQw4w9\nWgXcQ',
];

describe('parseEmbedUrl', () => {
  it.each(LINKS)('reads %s', (url, { provider, id, hash, src }) => {
    const embed = parseEmbedUrl(url);
    expect(embed?.provider).toBe(provider);
    expect(embed?.id).toBe(id);
    expect(embed?.hash).toBe(hash);
    expect(embedFrame(embed!).src).toBe(src);
  });

  it.each(NOT_EMBEDS)('rejects %j', (url) => {
    expect(parseEmbedUrl(url)).toBeNull();
  });

  it.each(LINKS)('returns what the post validator accepts for %s', (url) => {
    const result = parsePostContent({
      title: '',
      doc: {
        type: 'doc',
        content: [{ type: 'embed', attrs: parseEmbedUrl(url) }],
      },
      section: 'shop-news',
      event: false,
      featured: false,
      tags: [],
      summary: '',
      cover: null,
    });
    expect(result.ok).toBe(true);
  });
});

describe('embedFrame', () => {
  it.each([
    [
      YT,
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      'YouTube video',
      '16/9',
      'View on YouTube',
    ],
    [VIMEO, 'https://vimeo.com/123', 'Vimeo video', '16/9', 'View on Vimeo'],
    [
      UNLISTED,
      'https://vimeo.com/123/abc123de',
      'Vimeo video',
      '16/9',
      'View on Vimeo',
    ],
    [
      POST,
      'https://www.instagram.com/p/C1a_b-2/',
      'Instagram post',
      '4/5',
      'View on Instagram',
    ],
    [
      REEL,
      'https://www.instagram.com/reel/C1a_b-2/',
      'Instagram reel',
      '4/5',
      'View on Instagram',
    ],
    [
      TIKTOK,
      'https://www.tiktok.com/@/video/7234567890123456789',
      'TikTok video',
      '9/16',
      'View on TikTok',
    ],
  ])('frames $id', (embed, href, title, aspect, label) => {
    const frame = embedFrame(embed);
    expect(frame).toEqual({ src: embed.src, href, title, aspect, label });
    expect(parseEmbedUrl(href)?.id).toBe(embed.id);
  });

  it.each([
    { provider: 'youtube', id: '../x' },
    { provider: 'youtube', id: 'a?autoplay=1' },
    { provider: 'youtube', id: '' },
    { provider: 'tiktok', id: 'a'.repeat(65) },
    { provider: 'vimeo', id: '123', hash: 'abc123&x=1' },
    { provider: 'instagram', id: 'C1a_b-2' },
    { provider: 'instagram', id: 'tv-C1a_b-2' },
  ] as const)('refuses to build a URL from $provider $id', (embed) => {
    expect(() => embedFrame(embed)).toThrow('Invalid embed');
  });
});
