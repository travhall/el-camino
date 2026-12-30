// @vitest-environment node
import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { Block, PostDoc, PostRecord } from '../types';
import fixtures from './fixtures/wordpress.json';

// Every Blobs store the importer writes, as one map of `<store>/<key>`, with
// the conditional writes of @netlify/blobs honoured.
const fake = vi.hoisted(() => {
  const data = new Map<string, { value: unknown; etag: string }>();
  let version = 0;
  /** Writes of keys starting with `broken` reject. */
  const state = { broken: '', brokenTimes: Infinity };

  const getStore = ({ name }: { name: string }) => {
    const read = (key: string) => {
      const found = data.get(`${name}/${key}`);
      return found ? structuredClone(found.value) : null;
    };
    const write = (
      key: string,
      value: unknown,
      options: { onlyIfNew?: boolean; onlyIfMatch?: string } = {}
    ) => {
      const full = `${name}/${key}`;
      if (
        state.broken &&
        full.startsWith(state.broken) &&
        state.brokenTimes-- > 0
      ) {
        throw new Error('write failed');
      }
      const current = data.get(full);
      if (options.onlyIfNew && current) return { modified: false };
      if (options.onlyIfMatch && current?.etag !== options.onlyIfMatch) {
        return { modified: false };
      }
      const etag = `"${++version}"`;
      data.set(full, { value: structuredClone(value), etag });
      return { modified: true, etag };
    };
    return {
      get: async (key: string) => read(key),
      getWithMetadata: async (key: string) => {
        const found = data.get(`${name}/${key}`);
        return found ? { data: read(key), etag: found.etag } : null;
      },
      set: async (key: string, value: unknown) => write(key, value),
      setJSON: async (
        key: string,
        value: unknown,
        options?: { onlyIfNew?: boolean; onlyIfMatch?: string }
      ) => write(key, value, options),
      list: async ({ prefix = '' }: { prefix?: string } = {}) => ({
        blobs: [...data]
          .filter(([key]) => key.startsWith(`${name}/${prefix}`))
          .map(([key, { etag }]) => ({
            key: key.slice(name.length + 1),
            etag,
          })),
        directories: [],
      }),
      delete: async (key: string) => {
        data.delete(`${name}/${key}`);
      },
    };
  };

  return { data, state, getStore };
});

vi.mock('@netlify/blobs', () => ({ getStore: vi.fn(fake.getStore) }));

import {
  convertWordPressHtml,
  importFromWordPress,
  readImportReport,
  saveImportReport,
  UnusableImage,
} from '../importWordPress';
import { getPost, readIndex, savePost } from '../store';
import { parsePostContent } from '../validate';

const MEDIA = 'a'.repeat(32);

const addImage = vi.fn<Parameters<typeof convertWordPressHtml>[1]>(
  async () => ({ mediaId: MEDIA, width: 1200, height: 800 })
);

/** Convert, and check that the validator accepts what came out. */
async function convert(html: string, add = addImage) {
  const result = await convertWordPressHtml(html, add);
  const parsed = parsePostContent({
    title: 'T',
    doc: result.doc,
    section: 'shop-news',
    event: false,
    featured: false,
    tags: [],
    summary: '',
    cover: null,
  });
  expect(parsed.ok && parsed.content.doc).toEqual(result.doc);
  return result;
}

const blocks = async (html: string) => (await convert(html)).doc.content;

const text = (value: string, ...marks: object[]) => ({
  type: 'text',
  text: value,
  ...(marks.length && { marks }),
});
const br = { type: 'hardBreak' };
const p = (...content: object[]) => ({ type: 'paragraph', content });
const item = (...content: object[]) => ({ type: 'listItem', content });
const bold = { type: 'bold' };
const italic = { type: 'italic' };
const link = (href: string) => ({ type: 'link', attrs: { href } });
const youtube = {
  type: 'embed',
  attrs: { provider: 'youtube', id: 'LyOeNcN_xwA' },
};
const photo = (over: object = {}) => ({
  type: 'photo',
  attrs: {
    mediaId: MEDIA,
    width: 1200,
    height: 800,
    alt: '',
    caption: '',
    ...over,
  },
});

beforeEach(() => {
  fake.data.clear();
  fake.state.broken = '';
  fake.state.brokenTimes = Infinity;
  addImage.mockClear();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('convertWordPressHtml', () => {
  it('converts paragraphs with bold, italic, links and breaks', async () => {
    const result = await convert(
      '\n<p class="wp-block-paragraph">We won the&nbsp;<strong>Award</strong> &#8220;today&#8221;.<br>\n' +
        '<em>Ask <a href="https://example.com/a?x=1&#038;y=2">us</a></em> <b>or</b> <i>not</i> </p>\n'
    );
    expect(result).toEqual({
      unconverted: [],
      doc: {
        type: 'doc',
        content: [
          p(
            text('We won the\u00a0'),
            text('Award', bold),
            text(' “today”.'),
            br,
            text('Ask ', italic),
            text('us', italic, link('https://example.com/a?x=1&y=2')),
            text(' '),
            text('or', bold),
            text(' '),
            text('not', italic)
          ),
        ],
      },
    });
  });

  it('keeps mailto and same-site links', async () => {
    expect(
      await blocks(
        '<p><a href="mailto:a@b.com/">mail</a> <a href=" /shop/all ">shop</a></p>'
      )
    ).toEqual([
      p(
        text('mail', link('mailto:a@b.com/')),
        text(' '),
        text('shop', link('/shop/all'))
      ),
    ]);
  });

  it.each(['tel:715-912-1169', '#top', '//evil.example/x', 'javascript:x'])(
    'keeps the text of the link to %s, drops the link and reports it',
    async (href) => {
      const result = await convert(`<p>Call <a href="${href}">here</a></p>`);
      expect(result.doc.content).toEqual([p(text('Call here'))]);
      expect(result.unconverted).toEqual([`link to ${href}`]);
    }
  );

  it('reports a link with nothing to click on', async () => {
    const result = await convert(
      '<p>Hi <a href="https://example.com/x"><span class="icon"></span></a></p>'
    );
    expect(result.unconverted).toEqual([
      'link without text to https://example.com/x',
    ]);
  });

  it('converts lists, nested ones too', async () => {
    expect(
      await blocks(
        '<ul class="wp-block-list">\n<li>One</li>\n\n<li><strong>Two</strong>' +
          '<ol><li>Deeper</li></ol></li>\n</ul><ol><li>First</li></ol>'
      )
    ).toEqual([
      {
        type: 'bulletList',
        content: [
          item(p(text('One'))),
          item(p(text('Two', bold)), {
            type: 'orderedList',
            content: [item(p(text('Deeper')))],
          }),
        ],
      },
      { type: 'orderedList', content: [item(p(text('First')))] },
    ]);
  });

  it('never emits an empty list, item, quote or paragraph', async () => {
    const result = await convert(
      '<ul><li></li><li> &nbsp; </li></ul><ol></ol><blockquote><p></p></blockquote>' +
        '<p>&nbsp;</p><p><br></p><h2> </h2><ul><li></li><li>Kept</li></ul>'
    );
    expect(result).toEqual({
      unconverted: [],
      doc: {
        type: 'doc',
        content: [{ type: 'bulletList', content: [item(p(text('Kept')))] }],
      },
    });
  });

  it('reports list numbering it cannot keep', async () => {
    const result = await convert(
      '<ol start="4" reversed type="a"><li value="9">x</li></ol>'
    );
    expect(result.unconverted).toEqual([
      'ordered list start="4"',
      'ordered list reversed=""',
      'ordered list type="a"',
      'list item value="9"',
    ]);
  });

  it('maps headings to levels 2 and 3', async () => {
    expect(
      await blocks('<h1>a</h1><h2>b</h2><h3>c</h3><h4>d</h4><h6>e</h6>')
    ).toEqual(
      [
        [2, 'a'],
        [2, 'b'],
        [3, 'c'],
        [3, 'd'],
        [3, 'e'],
      ].map(([level, value]) => ({
        type: 'heading',
        attrs: { level },
        content: [text(value as string)],
      }))
    );
  });

  it('converts quotes and dividers', async () => {
    expect(
      await blocks(
        '<blockquote><p>Skate.</p><cite>Ty</cite></blockquote><hr class="x" />'
      )
    ).toEqual([
      {
        type: 'blockquote',
        attrs: { cite: 'Ty' },
        content: [p(text('Skate.'))],
      },
      { type: 'horizontalRule' },
    ]);
  });

  it.each([
    [
      'an embed figure',
      '<figure class="wp-block-embed"><div class="wp-block-embed__wrapper">\n<iframe src="https://www.youtube.com/embed/LyOeNcN_xwA?feature=oembed"></iframe>\n</div></figure>',
    ],
    [
      'a bare iframe',
      '<iframe src="//www.youtube.com/embed/LyOeNcN_xwA"></iframe>',
    ],
    [
      'an embed figure WordPress left as a link',
      '<figure class="wp-block-embed"><div class="wp-block-embed__wrapper">\nhttps://youtu.be/LyOeNcN_xwA\n</div></figure>',
    ],
    [
      'a classic embed inside a paragraph',
      '<p><span class="embed-youtube"><iframe class="youtube-player" src="https://www.youtube.com/embed/LyOeNcN_xwA?version=3&#038;rel=1"></iframe></span></p>',
    ],
  ])('turns %s into an embed', async (_name, html) => {
    expect(await convert(html)).toEqual({
      unconverted: [],
      doc: { type: 'doc', content: [youtube] },
    });
  });

  it('keeps the caption of an embed as a paragraph', async () => {
    expect(
      await blocks(
        '<figure class="wp-block-embed"><iframe src="https://youtu.be/LyOeNcN_xwA"></iframe><figcaption>Watch</figcaption></figure>'
      )
    ).toEqual([youtube, p(text('Watch'))]);
  });

  it('turns an Instagram embed quote into an embed', async () => {
    const result = await convert(
      '<blockquote class="instagram-media" data-instgrm-permalink="https://www.instagram.com/p/AbC123/?utm=1"><p>A post</p></blockquote>'
    );
    expect(result.doc.content).toEqual([
      { type: 'embed', attrs: { provider: 'instagram', id: 'p-AbC123' } },
    ]);
  });

  it.each([
    'https://open.spotify.com/embed/track/1',
    'https://www.youtube.com/embed/videoseries?list=PL1',
  ])('reports the frame of %s', async (src) => {
    const result = await convert(`<p>Listen</p><iframe src="${src}"></iframe>`);
    expect(result.doc.content).toEqual([p(text('Listen'))]);
    expect(result.unconverted).toEqual([`iframe ${src}`]);
  });

  it('reports an embed block it could not turn into an embed', async () => {
    const url = 'https://open.spotify.com/track/1';
    const result = await convert(
      `<figure class="wp-block-embed"><div class="wp-block-embed__wrapper">\n${url}\n</div></figure>`
    );
    expect(result.doc.content).toEqual([p(text(url))]);
    expect(result.unconverted).toEqual([`embed ${url}`]);
  });

  it.each([
    [
      'a frame',
      '<iframe src="https://www.youtube.com/embed/LyOeNcN_xwA?start=90&amp;list=PL1"></iframe>',
      'https://www.youtube.com/embed/LyOeNcN_xwA?start=90&list=PL1',
      ['start=90', 'list=PL1'],
    ],
    [
      'an embed link',
      '<figure class="wp-block-embed"><div class="wp-block-embed__wrapper">\nhttps://www.youtube.com/watch?v=LyOeNcN_xwA&amp;t=90\n</div></figure>',
      'https://www.youtube.com/watch?v=LyOeNcN_xwA&t=90',
      ['t=90'],
    ],
  ])(
    'reports the start time or playlist %s loses',
    async (_name, html, address, settings) => {
      const result = await convert(html);
      expect(result.doc.content).toEqual([youtube]);
      expect(result.unconverted).toEqual(
        settings.map((setting) => `video setting ${setting} of ${address}`)
      );
    }
  );

  it('reports the start time written after the # of a Vimeo link', async () => {
    const src = 'https://player.vimeo.com/video/123#t=30s';
    const result = await convert(`<iframe src="${src}"></iframe>`);
    expect(result.unconverted).toEqual([`video setting t=30s of ${src}`]);
  });

  it.each([
    ['a frame', '<iframe src="https://youtu.be/LyOeNcN_xwA"></iframe>'],
    [
      'an embed link',
      '<figure class="wp-block-embed"><div class="wp-block-embed__wrapper">https://youtu.be/LyOeNcN_xwA</div></figure>',
    ],
  ])('reports a link around %s', async (_name, html) => {
    const result = await convert(`<a href="https://e.com">${html}</a>`);
    expect(result.doc.content).toEqual([youtube]);
    expect(result.unconverted).toEqual(['link on an embed to https://e.com']);
  });

  it.each([
    ['<p class="has-text-align-center">Hi</p>', 'text aligned center'],
    ['<p style="TEXT-ALIGN: right;">Hi</p>', 'text aligned right'],
    ['<h2 class="has-text-align-justify">Hi</h2>', 'text aligned justify'],
    ['<p align="center">Hi</p>', 'text aligned center'],
    ['<center>Hi</center>', 'text aligned center'],
    [
      '<figure class="wp-block-image alignleft"><img src="https://x.test/a.jpg"></figure>',
      'floated left',
    ],
    ['<img class="alignright" src="https://x.test/a.jpg">', 'floated right'],
    ['<ul><li style="text-align:center">Hi</li></ul>', 'text aligned center'],
    ['<ol><li class="has-text-align-right">Hi</li></ol>', 'text aligned right'],
    ['<img align="right" src="https://x.test/a.jpg">', 'floated right'],
    ['<img style="float: left" src="https://x.test/a.jpg">', 'floated left'],
    [
      '<figure><img src="https://x.test/a.jpg"><figcaption class="has-text-align-right">Hi</figcaption></figure>',
      'text aligned right',
    ],
  ])('reports the alignment of %s', async (html, what) => {
    expect((await convert(html)).unconverted).toEqual([what]);
  });

  it.each([
    '<p class="has-text-align-left" style="text-align:left">Hi</p>',
    '<span class="embed-youtube" style="text-align:center; display: block;"><iframe src="https://youtu.be/LyOeNcN_xwA"></iframe></span>',
    '<figure class="aligncenter"><img src="https://x.test/a.jpg"></figure>',
  ])('reports no alignment for %s', async (html) => {
    expect((await convert(html)).unconverted).toEqual([]);
  });

  it('turns an image into a photo, sized from data-orig-size', async () => {
    const result = await blocks(
      '<p>Look <img src="https://x.test/a.jpg?w=300" data-orig-file="https://x.test/a.jpg" data-orig-size="2000,1500" width="300" height="225" alt="A deck &#038; grip"> here</p>'
    );
    expect(addImage).toHaveBeenCalledWith('https://x.test/a.jpg');
    expect(result).toEqual([
      p(text('Look')),
      photo({ width: 2000, height: 1500, alt: 'A deck & grip' }),
      p(text('here')),
    ]);
  });

  it('sizes a photo from width and height, else 1200 by 800', async () => {
    expect(
      await blocks(
        '<img src="/wp-content/b.jpg" width="640" height="360"><img src="https://x.test/c.jpg" width="100%">'
      )
    ).toEqual([photo({ width: 640, height: 360 }), photo()]);
    expect(addImage).toHaveBeenNthCalledWith(
      1,
      'https://elcaminoskateshop.wordpress.com/wp-content/b.jpg'
    );
  });

  it('keeps a figure caption on its photo', async () => {
    expect(
      await blocks(
        '<figure class="wp-block-image"><img src="https://x.test/a.jpg"><figcaption class="wp-element-caption">The new wall</figcaption></figure>'
      )
    ).toEqual([photo({ caption: 'The new wall' })]);
  });

  it('keeps each photo of a gallery and its caption', async () => {
    expect(
      await blocks(
        '<figure class="wp-block-gallery"><figure><img src="https://x.test/a.jpg"></figure>' +
          '<figure><img src="https://x.test/b.jpg"></figure><figcaption>Both</figcaption></figure>'
      )
    ).toEqual([photo(), photo(), p(text('Both'))]);
  });

  it('reports what a caption or a linked image loses', async () => {
    const result = await convert(
      '<figure><a href="https://example.com/page"><img src="https://x.test/a.jpg"></a>' +
        '<figcaption>By <a href="https://example.com/ty"><em>Ty</em></a></figcaption></figure>'
    );
    expect(result.doc.content).toEqual([photo({ caption: 'By Ty' })]);
    expect(result.unconverted).toEqual([
      'link on an image to https://example.com/page',
      'link in a caption to https://example.com/ty',
      'formatting in a caption',
    ]);
  });

  it('keeps an emoji image as its character', async () => {
    expect(
      await blocks(
        '<p>Stoked <img class="wp-smiley" alt="🛹" src="https://s0.wp.com/x.svg"></p>'
      )
    ).toEqual([p(text('Stoked 🛹'))]);
    expect(addImage).not.toHaveBeenCalled();
  });

  it('reports an image that can never be imported', async () => {
    const add = vi.fn(async () => {
      throw new UnusableImage('HTTP 404');
    });
    const result = await convert('<img src="https://x.test/gone.jpg">', add);
    expect(result).toEqual({
      doc: { type: 'doc', content: [] },
      unconverted: ['image https://x.test/gone.jpg (HTTP 404)'],
    });
  });

  it('fails when an image could not be downloaded this time', async () => {
    const add = vi.fn(async () => {
      throw new Error('HTTP 503');
    });
    await expect(
      convertWordPressHtml('<img src="https://x.test/a.jpg">', add)
    ).rejects.toThrow('HTTP 503');
  });

  it('reports a table and keeps its text', async () => {
    const result = await convert(
      '<figure class="wp-block-table"><table><thead><tr><th>Size</th><th>Price</th></tr></thead>' +
        '<tbody><tr><td>8.0</td><td><strong>$60</strong></td></tr></tbody></table></figure>'
    );
    expect(result.unconverted).toEqual(['table']);
    expect(result.doc.content).toEqual([
      p(text('Size Price'), br, text('8.0 '), text('$60', bold)),
    ]);
  });

  it('reports a product showcase block with its SKUs', async () => {
    const { unconverted } = await convert(
      '<p>Picks</p>\n<div class="wp-block-product-showcase">\n' +
        '<!-- data-product-skus="SPITFIRE-SOCKS, THRASHER-HOODY" -->\n' +
        '<!-- data-title="Staff Picks" -->\n</div>'
    );
    expect(unconverted).toEqual([
      'product showcase block (SKUs SPITFIRE-SOCKS, THRASHER-HOODY)',
    ]);
  });

  it.each([
    [
      '<div data-product-skus="A,B"></div>',
      'product showcase block (SKUs A, B)',
    ],
    [
      '<div data-product-ids="ID1,ID2"></div>',
      'product showcase block (product IDs ID1, ID2)',
    ],
    ['<div class="wp-block-product-showcase"></div>', 'product showcase block'],
  ])('reports the showcase %s', async (html, what) => {
    expect((await convert(html)).unconverted).toEqual([what]);
  });

  it('reports an event block with its title and SKUs', async () => {
    const { unconverted } = await convert(
      '<div class="wp-block-event">\n' +
        '     <!-- data-title="Saturday Session" -->\n' +
        '     <!-- data-date="2025-09-15" -->\n' +
        '     <!-- data-featured-products="A,B" -->\n</div>'
    );
    expect(unconverted).toEqual(['event block "Saturday Session" (SKUs A, B)']);
    expect(
      (await convert('<div data-title="Jam" data-date="2025-09-15"></div>'))
        .unconverted
    ).toEqual(['event block "Jam"']);
  });

  it('reports a team member block with its name and SKUs', async () => {
    const { unconverted } = await convert(
      '<div class="wp-block-team-member" data-name="Sam" data-role="Rider" ' +
        'data-favorite-products="A"></div>'
    );
    expect(unconverted).toEqual(['team member block "Sam" (SKUs A)']);
    expect(
      (await convert('<div data-name="Jo" data-role="Owner"></div>'))
        .unconverted
    ).toEqual(['team member block "Jo"']);
  });

  it('reports every element it cannot represent', async () => {
    const result = await convert(
      '<p><u>under</u> <s>gone</s></p>' +
        '<video src="https://x.test/v.mp4">No video</video>' +
        '<script src="https://x.test/s.js">alert(1)</script><style>a{}</style>' +
        '<form><button>Buy</button></form>' +
        '<div class="wp-block-columns"><div><p>Left</p></div></div>' +
        '<pre class="wp-block-verse">one<br>two\nthree</pre>'
    );
    expect(result.unconverted).toEqual([
      'u',
      's',
      'video https://x.test/v.mp4',
      'script https://x.test/s.js',
      'style',
      'form',
      'button',
      'columns layout',
      'pre',
    ]);
    expect(result.doc.content).toEqual([
      p(text('under gone')),
      p(text('No video')),
      p(text('Buy')),
      p(text('Left')),
      p(text('one'), br, text('two'), br, text('three')),
    ]);
  });
});

const jpeg = (name: string) =>
  new Uint8Array([0xff, 0xd8, 0xff, ...new TextEncoder().encode(name)]);

type Fixtures = typeof fixtures;
type Item = Fixtures['posts']['posts'][number];

const lists = (): Fixtures => structuredClone(fixtures);

/** WordPress: the two lists, and every image unless `images` says otherwise. */
function wordpress(
  data: Fixtures = lists(),
  images: Record<string, () => Response> = {}
) {
  return vi.fn(async (input: string | URL | Request) => {
    const url = String(input);
    if (url.startsWith('https://public-api.wordpress.com/')) {
      return Response.json(url.includes('type=page') ? data.pages : data.posts);
    }
    return images[url]?.() ?? new Response(jpeg(url));
  });
}

const run = (fetcher = wordpress()) => importFromWordPress(fetcher);

const record = async (id: string): Promise<PostRecord> =>
  (await getPost(id))!.post;

const firstPost = (data: Fixtures, over: Partial<Item>) => {
  Object.assign(data.posts.posts[0], over);
  return data;
};

const paragraphsOf = (doc: PostDoc): Block[] => doc.content;

describe('importFromWordPress', () => {
  it('imports posts and pages, keeping ids, slugs and dates', async () => {
    const fetcher = wordpress();
    expect(await run(fetcher)).toEqual({
      created: 3,
      skipped: 0,
      problems: [],
    });

    const asked = fetcher.mock.calls.map(([url]) => String(url));
    expect(asked[0]).toBe(
      'https://public-api.wordpress.com/rest/v1.1/sites/elcaminoskateshop.wordpress.com/posts?number=100&fields=ID,title,date,modified,excerpt,content,slug,post_thumbnail,author,categories,tags'
    );
    expect(asked[1]).toBe(`${asked[0]}&type=page`);

    const mouse = await record('wp-314');
    expect(mouse).toMatchObject({
      kind: 'post',
      slug: 'mouse-by-girl-skateboards',
      author: 'Ty',
      publishedAt: '2026-03-31T01:43:18.000Z',
      modifiedAt: '2026-04-02T14:00:00.000Z',
    });
    expect(mouse.published).toEqual(mouse.draft);
    expect(mouse.published).toMatchObject({
      title: 'Girl Skateboard’s Mouse & more',
      summary: 'A video worth watching […]',
      section: 'classic-vid',
      featured: true,
      event: false,
      tags: [
        { name: 'Girl Skateboards', slug: 'girl-skateboards' },
        { name: 'Tim O’Connor', slug: 'tim-oconnor' },
      ],
      cover: { width: 1080, height: 1080 },
    });
    expect(fake.data.has(`media/${mouse.published!.cover!.mediaId}`)).toBe(
      true
    );
    expect(paragraphsOf(mouse.published!.doc).map((b) => b.type)).toEqual([
      'paragraph',
      'embed',
    ]);

    expect((await record('wp-271')).published).toMatchObject({
      section: 'shop-news',
      event: true,
      featured: false,
      tags: [{ name: 'Event', slug: 'event' }],
      summary: '',
      cover: null,
    });
    expect((await record('wp-271')).author).toBe('elcaminoboardshop');
    // Never edited there, as far as it says: modified when published.
    expect((await record('wp-271')).modifiedAt).toBe(
      '2026-03-31T05:46:08.000Z'
    );

    expect(await record('wp-43')).toMatchObject({
      kind: 'page',
      slug: 'return-policy',
      publishedAt: '2025-08-19T15:00:00.000Z',
      published: { title: 'Return Policy', summary: 'Return & Refund Policy' },
    });
    expect((await readIndex()).map((entry) => entry.id)).toEqual([
      'wp-271',
      'wp-314',
      'wp-43',
    ]);
  });

  it('leaves what it already imported as it is, edits and all', async () => {
    await run();
    const found = (await getPost('wp-314'))!;
    await savePost(
      { ...found.post, draft: { ...found.post.draft, title: 'Edited' } },
      found.etag
    );
    const edited = await getPost('wp-314');

    const fetcher = wordpress();
    expect(await run(fetcher)).toEqual({
      created: 0,
      skipped: 3,
      problems: [],
    });
    expect(await getPost('wp-314')).toEqual(edited);
    expect(fetcher).toHaveBeenCalledTimes(2); // no image downloaded again
  });

  it('publishes a post a run left half imported, unless it is in the trash', async () => {
    await run();
    for (const [id, trashedAt] of [
      ['wp-314', null],
      ['wp-271', '2026-06-01T00:00:00.000Z'],
    ] as const) {
      const found = (await getPost(id))!;
      await savePost(
        { ...found.post, published: null, publishedAt: null, trashedAt },
        found.etag
      );
    }

    expect(await run()).toEqual({ created: 1, skipped: 2, problems: [] });
    expect(await record('wp-314')).toMatchObject({
      slug: 'mouse-by-girl-skateboards',
      publishedAt: '2026-03-31T01:43:18.000Z',
    });
    expect((await record('wp-271')).publishedAt).toBeNull();
    expect((await readIndex()).map((entry) => entry.id)).toEqual([
      'wp-314',
      'wp-43',
    ]);
  });

  it('reports a post that fails and imports the rest', async () => {
    const data = firstPost(lists(), { title: 'x'.repeat(301) });
    expect(await run(wordpress(data))).toEqual({
      created: 2,
      skipped: 0,
      problems: [
        { slug: 'mouse-by-girl-skateboards', reason: 'Invalid title' },
      ],
    });
    expect(await getPost('wp-314')).toBeNull();
  });

  it('files a post under any section the editor offers', async () => {
    const data = firstPost(lists(), {
      categories: {
        'Skate Jam': { name: 'Skate Jam', slug: 'skate-jam' },
      },
    } as unknown as Partial<Item>);
    const result = await run(wordpress(data));

    expect(result.problems).toEqual([]);
    expect((await record('wp-314')).published?.section).toBe('skate-jam');
  });

  it('names the post for everything it could not convert', async () => {
    const data = firstPost(lists(), {
      content:
        '<p><a href="tel:1">Call</a></p><table><tr><td>a</td></tr></table>',
      excerpt: `<p>${'long '.repeat(300)}</p>`,
      categories: {
        Contests: { name: 'Contests', slug: 'contests' },
        'Classic Vid': { name: 'Classic Vid', slug: 'classic-vid' },
        News: { name: 'News', slug: 'news' },
      },
      tags: {
        ' ': { name: ' ', slug: 'blank' },
        Odd: { name: 'Odd', slug: 'a/b' },
        Fine: { name: 'Fine', slug: 'fine' },
      },
    } as unknown as Partial<Item>);
    const result = await run(wordpress(data));

    expect(result.created).toBe(3);
    expect(result.problems.map((problem) => problem.slug)).toEqual(
      Array(6).fill('mouse-by-girl-skateboards')
    );
    expect(result.problems.map((problem) => problem.reason)).toEqual([
      'Not converted: link to tel:1',
      'Not converted: table',
      'The summary was cut to 1000 characters',
      'Category not kept: Contests',
      'It is in both Shop News and Classic Vid; imported as Classic Vid',
      'Tag not kept: Odd',
    ]);
    const { published } = await record('wp-314');
    expect(published!.summary).toHaveLength(1000);
    expect(published!.tags).toEqual([{ name: 'Fine', slug: 'fine' }]);
  });

  it('keeps the first 50 tags', async () => {
    const tags = Object.fromEntries(
      Array.from({ length: 52 }, (_, i) => [
        `T${i}`,
        { name: `T${i}`, slug: `t${i}` },
      ])
    );
    const data = firstPost(lists(), { tags } as unknown as Partial<Item>);
    const result = await run(wordpress(data));
    expect(result.problems).toEqual([
      { slug: 'mouse-by-girl-skateboards', reason: 'Tag not kept: T50' },
      { slug: 'mouse-by-girl-skateboards', reason: 'Tag not kept: T51' },
    ]);
  });

  it('says so when an address had to change', async () => {
    const data = lists();
    data.posts.posts[1].slug = data.posts.posts[0].slug;
    const result = await run(wordpress(data));
    expect(result.problems).toEqual([
      {
        slug: 'mouse-by-girl-skateboards',
        reason:
          'Its address is now mouse-by-girl-skateboards-2: another one already uses mouse-by-girl-skateboards',
      },
    ]);
    expect((await run(wordpress(data))).problems).toEqual(result.problems);
  });

  const COVER =
    'https://elcaminoskateshop.wordpress.com/wp-content/uploads/mouse.jpg';

  it.each([
    ['is gone', () => new Response(null, { status: 404 }), 'HTTP 404'],
    [
      'is not a picture we serve',
      () => new Response('GIF89a'),
      'not a JPEG, PNG or WebP image',
    ],
  ])('imports without a cover that %s', async (_name, answer, why) => {
    const result = await run(wordpress(lists(), { [COVER]: answer }));
    expect(result.created).toBe(3);
    expect(result.problems).toEqual([
      {
        slug: 'mouse-by-girl-skateboards',
        reason: `Cover not imported: ${COVER} (${why})`,
      },
    ]);
    expect((await record('wp-314')).published!.cover).toBeNull();
  });

  it('leaves a post for the next run when a download fails', async () => {
    const down = { [COVER]: () => new Response(null, { status: 503 }) };
    const first = await run(wordpress(lists(), down));
    expect(first).toMatchObject({ created: 2, skipped: 0 });
    expect(first.problems).toEqual([
      {
        slug: 'mouse-by-girl-skateboards',
        reason: `Could not download ${COVER}: HTTP 503`,
      },
    ]);
    expect(await getPost('wp-314')).toBeNull();

    expect(await run()).toEqual({ created: 1, skipped: 2, problems: [] });
  });

  it('lists a post again that a stopped run published but never listed', async () => {
    await run();
    fake.data.set('posts/index', { value: [], etag: '"stale"' });

    expect(await run()).toEqual({ created: 0, skipped: 3, problems: [] });
    expect(await readIndex()).toHaveLength(3);
  });

  it('names the image when the download does not answer', async () => {
    const down = {
      [COVER]: () => {
        throw new TypeError('fetch failed');
      },
    };
    expect((await run(wordpress(lists(), down))).problems).toEqual([
      {
        slug: 'mouse-by-girl-skateboards',
        reason: `Could not download ${COVER}: fetch failed`,
      },
    ]);
  });

  /** Import with the first post's cover at `url`. */
  async function importCover(
    url: string,
    answers: Record<string, () => Response> = {}
  ) {
    const data = firstPost(lists(), {
      post_thumbnail: { URL: url, width: 10, height: 10 },
    });
    const fetcher = wordpress(data, answers);
    const { problems } = await run(fetcher);
    return {
      problems: problems.map((problem) => problem.reason),
      asked: fetcher.mock.calls.slice(2),
      cover: (await record('wp-314')).published!.cover,
    };
  }

  const refused = (url: string, why: string) => [
    `Cover not imported: ${url} (${why})`,
  ];

  it.each([
    'http://169.254.169.254/latest',
    'https://169.254.169.254/latest',
    'http://elcaminoskateshop.wordpress.com/a.jpg',
    'https://elcaminoskateshop.wordpress.com:8443/a.jpg',
    'https://elcaminoskateshop.wordpress.com.evil.example/a.jpg',
    'https://evilfiles.wordpress.com/a.jpg',
    'https://other.wordpress.com/a.jpg',
    'https://i3.wp.com/a.jpg',
    'data:image/png;base64,AAAA',
  ])('never asks for %s', async (url) => {
    const result = await importCover(url);
    expect(result.asked.map(([asked]) => String(asked))).not.toContain(url);
    expect(result.cover).toBeNull();
    expect(result.problems).toEqual(refused(url, 'not a WordPress image'));
  });

  it('lists an image in a post that is not from WordPress', async () => {
    const data = firstPost(lists(), {
      content: '<img src="http://169.254.169.254/latest">',
    });
    const fetcher = wordpress(data);
    const { problems } = await run(fetcher);
    expect(problems.map((problem) => problem.reason)).toEqual([
      'Not converted: image http://169.254.169.254/latest (not a WordPress image)',
    ]);
    expect(fetcher.mock.calls.map(([url]) => String(url))).not.toContain(
      'http://169.254.169.254/latest'
    );
  });

  it.each([
    'https://elcaminoskateshop.files.wordpress.com/a.jpg',
    'https://i0.wp.com/elcaminoskateshop.wordpress.com/a.jpg',
    'https://i2.wp.com/a.jpg',
  ])('imports an image from %s', async (url) => {
    const result = await importCover(url);
    expect(result.problems).toEqual([]);
    expect(result.cover).not.toBeNull();
  });

  const START = 'https://elcaminoskateshop.wordpress.com/start.jpg';
  const redirect = (location: string) => () =>
    new Response(null, { status: 302, headers: { location } });

  it('follows a redirect that stays with WordPress', async () => {
    const next = 'https://elcaminoskateshop.files.wordpress.com/a.jpg';
    const result = await importCover(START, { [START]: redirect(next) });
    expect(result.problems).toEqual([]);
    expect(result.cover).not.toBeNull();
    const [first, second] = result.asked as unknown as [string, RequestInit][];
    expect([first[0], second[0]]).toEqual([START, next]);
    expect(first[1].redirect).toBe('manual');
    expect(second[1].redirect).toBe('manual');
  });

  it('does not follow a redirect anywhere else', async () => {
    const away = 'http://169.254.169.254/latest';
    const result = await importCover(START, { [START]: redirect(away) });
    expect(result.asked.map(([url]) => String(url))).not.toContain(away);
    expect(result.cover).toBeNull();
    expect(result.problems).toEqual(refused(START, 'not a WordPress image'));
  });

  it('gives up on a redirect that goes round', async () => {
    const result = await importCover(START, {
      [START]: redirect('/start.jpg'),
    });
    expect(result.problems).toEqual(refused(START, 'too many redirects'));
    expect(result.asked.filter(([url]) => String(url) === START)).toHaveLength(
      4
    );
  });

  const MB = 1024 * 1024;

  it('does not read an image said to be over 20 MB', async () => {
    const pull = vi.fn();
    const big = () =>
      new Response(new ReadableStream({ pull }, { highWaterMark: 0 }), {
        headers: { 'content-length': String(20 * MB + 1) },
      });
    const result = await importCover(START, { [START]: big });
    expect(result.problems).toEqual(refused(START, 'larger than 20 MB'));
    expect(pull).not.toHaveBeenCalled();
  });

  it('stops a download that passes 20 MB', async () => {
    let sent = 0;
    const cancel = vi.fn();
    const endless = () =>
      new Response(
        new ReadableStream({
          pull(controller) {
            const chunk = new Uint8Array(MB);
            if (!sent) chunk.set([0xff, 0xd8, 0xff]);
            sent++;
            // An end, so that code with no limit fails instead of hanging.
            if (sent > 40) return controller.close();
            controller.enqueue(chunk);
          },
          cancel,
        })
      );
    const result = await importCover(START, { [START]: endless });
    expect(result.problems).toEqual(refused(START, 'larger than 20 MB'));
    expect(cancel).toHaveBeenCalled();
    expect(sent).toBeLessThan(25);
  });

  const lossy = () =>
    firstPost(lists(), { content: '<table><tr><td>a</td></tr></table>' });
  const lost = [
    { slug: 'mouse-by-girl-skateboards', reason: 'Not converted: table' },
  ];

  it('still lists what a post lost when the import runs again', async () => {
    expect((await run(wordpress(lossy()))).problems).toEqual(lost);
    expect(await run(wordpress(lossy()))).toEqual({
      created: 0,
      skipped: 3,
      problems: lost,
    });
  });

  it('lists what a post lost after publishing what a stopped run left', async () => {
    await run(wordpress(lossy()));
    const found = (await getPost('wp-314'))!;
    await savePost(
      { ...found.post, published: null, publishedAt: null },
      found.etag
    );

    expect(await run(wordpress(lossy()))).toEqual({
      created: 1,
      skipped: 2,
      problems: lost,
    });
  });

  it('creates no post whose losses it could not keep', async () => {
    fake.state.broken = 'site-content-settings/wordpress-import-notes/wp-314';
    const result = await run(wordpress(lossy()));
    expect(result.created).toBe(2);
    expect(await getPost('wp-314')).toBeNull();
    expect(result.problems.map((problem) => problem.reason)).toEqual([
      'Not converted: table',
      'write failed',
    ]);
  });

  it('rebuilds the list once at the end if a publish could not', async () => {
    fake.state.broken = 'posts/index';
    fake.state.brokenTimes = 1;
    expect((await run()).problems).toEqual([]);
    expect(await readIndex()).toHaveLength(3);
  });

  it('reports a list that still cannot be rebuilt', async () => {
    fake.state.broken = 'posts/index';
    const result = await run();
    expect(result.created).toBe(3);
    expect(result.problems).toEqual([
      {
        slug: 'post list',
        reason:
          'The imported posts are saved but the list of posts could not be updated. Run the import again.',
      },
    ]);
  });

  it('says so when WordPress holds more than one request returns', async () => {
    const data = lists();
    data.posts.found = 130;
    expect((await run(wordpress(data))).problems).toEqual([
      {
        slug: 'posts',
        reason: 'WordPress has 130 posts and only 2 were read',
      },
    ]);
  });

  it('fails as a whole, writing nothing, when WordPress does not answer', async () => {
    const fetcher = vi.fn(async () => new Response(null, { status: 500 }));
    await expect(importFromWordPress(fetcher)).rejects.toThrow('HTTP 500');
    expect(fake.data.size).toBe(0);
  });
});

describe('the last import report', () => {
  const result = {
    created: 1,
    skipped: 2,
    problems: [{ slug: 'a', reason: 'b' }],
  };

  it('is kept for the setup page', async () => {
    expect(await readImportReport()).toBeNull();
    await saveImportReport(result);
    expect(await readImportReport()).toEqual({
      ...result,
      at: expect.any(String),
    });
  });

  it('is not saved silently when the write fails', async () => {
    fake.state.broken = 'site-content-settings/';
    await expect(saveImportReport(result)).rejects.toThrow('write failed');
  });
});
