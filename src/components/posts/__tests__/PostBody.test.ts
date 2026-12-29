/**
 * Render tests for PostBody (plan 258) via AstroContainer.
 *
 * @vitest-environment node
 *
 * The repo-wide happy-dom environment makes Vite treat `.astro` imports as
 * browser modules (stubs that throw), so this file opts into node and parses
 * the rendered string with its own happy-dom window.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { Window } from 'happy-dom';
import PostBody from '@/components/posts/PostBody.astro';
import type { Block, PostDoc } from '@/lib/posts/types';

const readCatalog = vi.fn();
const cardStock = vi.fn();
vi.mock('@/lib/posts/catalog', () => ({ readCatalog: () => readCatalog() }));
vi.mock('@/lib/product/cardStock', () => ({
  cardStock: (products: unknown) => cardStock(products),
}));

/** Card stock with these Products sold out. */
const sold = (...ids: string[]) =>
  new Map(ids.map((id) => [id, { soldOut: true, sizes: [] }]));

const PHOTO = 'a'.repeat(32);
const SMALL_PHOTO = 'b'.repeat(32);

// The Image CDN, fed by our media route.
const resized = (id: string, width: number) =>
  `/.netlify/images?url=%2Fmedia%2F${id}&w=${width}&q=80`;

const paragraph = (text: string): Block => ({
  type: 'paragraph',
  content: [{ type: 'text', text }],
});

const doc: PostDoc = {
  type: 'doc',
  content: [
    {
      type: 'heading',
      attrs: { level: 2 },
      content: [{ type: 'text', text: 'Big news' }],
    },
    {
      type: 'heading',
      attrs: { level: 3 },
      content: [{ type: 'text', text: 'Smaller news' }],
    },
    paragraph('<img src=x onerror=alert(1)>'),
    {
      type: 'bulletList',
      content: [{ type: 'listItem', content: [paragraph('bullet')] }],
    },
    {
      type: 'orderedList',
      content: [{ type: 'listItem', content: [paragraph('first')] }],
    },
    { type: 'blockquote', content: [paragraph('quoted')] },
    { type: 'horizontalRule' },
    {
      type: 'photo',
      attrs: {
        mediaId: PHOTO,
        width: 2000,
        height: 1500,
        alt: 'A kickflip',
        caption: 'Ty <b>at</b> the "park"',
      },
    },
    {
      type: 'photo',
      attrs: {
        mediaId: SMALL_PHOTO,
        width: 320,
        height: 200,
        alt: '',
        caption: '',
      },
    },
    { type: 'embed', attrs: { provider: 'youtube', id: 'abc123' } },
    { type: 'embed', attrs: { provider: 'tiktok', id: '7123' } },
    {
      type: 'video',
      attrs: { publicId: 'clips/secret-video', width: 640, height: 360 },
    },
    {
      type: 'products',
      attrs: { items: [{ id: 'ITEM1', name: 'Secret Deck' }] },
    },
  ],
};

let html: string;
let body: InstanceType<Window['HTMLElement']>;

const product = (id: string, title: string) => ({
  id,
  title,
  price: 25,
  image: '',
  url: `/product/${id}`,
  variationId: `${id}-v`,
});

const parse = (rendered: string) => {
  const window = new Window();
  window.document.body.innerHTML = rendered;
  return window.document.body;
};

const render = async (blocks: Block[]) => {
  const container = await AstroContainer.create();
  return container.renderToString(PostBody, {
    props: { doc: { type: 'doc', content: blocks } },
  });
};

beforeAll(async () => {
  readCatalog.mockResolvedValue([]);
  cardStock.mockResolvedValue(sold());
  html = await render(doc.content);
  body = parse(html);
});

const all = (selector: string) => [...body.querySelectorAll(selector)];
const texts = (selector: string) =>
  all(selector).map((el) => el.textContent?.trim());

describe('PostBody', () => {
  it('renders the text blocks in their elements', () => {
    expect(texts('.post-body > h2')).toEqual(['Big news']);
    expect(texts('.post-body > h3')).toEqual(['Smaller news']);
    expect(texts('ul > li > p')).toEqual(['bullet']);
    expect(texts('ol > li > p')).toEqual(['first']);
    expect(texts('blockquote > p')).toEqual(['quoted']);
    expect(all('.post-body > hr')).toHaveLength(1);
  });

  it('keeps markup typed as text as text', () => {
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    // The two photos and the video's picture, none from the typed words.
    expect(all('img')).toHaveLength(3);
    expect(all('img[onerror]')).toHaveLength(0);
  });

  it('renders a photo with its sizes, srcset and lazy loading', () => {
    const [img] = all('img');
    const at = (w: number) => resized(PHOTO, w);

    expect(img.getAttribute('src')).toBe(at(1600));
    expect(img.getAttribute('srcset')).toBe(
      [480, 768, 1200, 1600].map((w) => `${at(w)} ${w}w`).join(', ')
    );
    expect(img.getAttribute('sizes')).toContain('100vw');
    expect(img.getAttribute('width')).toBe('2000');
    expect(img.getAttribute('height')).toBe('1500');
    expect(img.getAttribute('alt')).toBe('A kickflip');
    expect(img.getAttribute('loading')).toBe('lazy');
  });

  it('never offers a width larger than the photo, and keeps an empty alt', () => {
    const img = all('img')[1];

    expect(img.getAttribute('srcset')).toBe(
      `${resized(SMALL_PHOTO, 320)} 320w`
    );
    expect(img.getAttribute('alt')).toBe('');
  });

  it('escapes the caption, and leaves out an empty one', () => {
    expect(texts('figcaption')).toEqual(['Ty <b>at</b> the "park"']);
    expect(all('figcaption b')).toHaveLength(0);
  });

  // The player is heavy, so only its picture loads until it is asked for.
  it('stands a YouTube video in with its picture and a play button', () => {
    const facade = body.querySelector('.youtube-facade')!;

    expect(facade.getAttribute('data-videoid')).toBe('abc123');
    expect(facade.getAttribute('style')).toContain('aspect-ratio: 16/9');
    expect(all('iframe[src*="youtube"]')).toHaveLength(0);

    const picture = facade.querySelector('img')!;
    expect(picture.getAttribute('src')).toBe(
      'https://i.ytimg.com/vi/abc123/hqdefault.jpg'
    );
    expect(picture.getAttribute('loading')).toBe('lazy');

    const play = facade.querySelector('button.youtube-play-btn')!;
    expect(play.getAttribute('aria-label')).toBe('Play YouTube video');
    expect(play.getAttribute('data-videoid')).toBe('abc123');

    const [link] = all('a');
    expect(link.textContent?.trim()).toBe('View on YouTube');
    expect(link.getAttribute('href')).toBe(
      'https://www.youtube.com/watch?v=abc123'
    );
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
  });

  it('frames other videos lazily, the upright ones narrow', () => {
    const [tiktok] = all('iframe');

    expect(tiktok.getAttribute('title')).toBe('TikTok video');
    expect(tiktok.getAttribute('loading')).toBe('lazy');
    expect(tiktok.hasAttribute('allowfullscreen')).toBe(true);
    expect(tiktok.getAttribute('referrerpolicy')).toBe(
      'strict-origin-when-cross-origin'
    );
    const frame = tiktok.parentElement!;
    expect(frame.classList.contains('post-embed-vertical')).toBe(true);
    expect(frame.getAttribute('style')).toContain('aspect-ratio: 9/16');
  });

  it('renders nothing for an uploaded video without Cloudinary', () => {
    expect(html).not.toContain('secret-video');
    expect(all('video')).toHaveLength(0);
  });

  // `readCatalog` is empty when the catalog could not be read.
  it('renders nothing for Products when the catalog cannot be read', () => {
    expect(html).not.toContain('Secret Deck');
    expect(html).not.toContain('ITEM1');
  });
});

describe('PostBody uploaded video', () => {
  const clip = (width: number, height: number): Block => ({
    type: 'video',
    attrs: { publicId: 'posts/clip', width, height },
  });
  const delivery = 'https://res.cloudinary.com/demo/video/private';

  beforeAll(() => {
    vi.stubEnv('CLOUDINARY_CLOUD_NAME', 'demo');
    vi.stubEnv('CLOUDINARY_API_KEY', 'key');
    vi.stubEnv('CLOUDINARY_API_SECRET', 'shhh');
  });
  afterAll(() => {
    vi.unstubAllEnvs();
  });

  it('plays it in the page, fetching nothing but the poster until asked', async () => {
    const rendered = await render([clip(1920, 1080)]);
    const video = parse(rendered).querySelector('.post-body > video')!;

    expect(video.hasAttribute('controls')).toBe(true);
    expect(video.hasAttribute('playsinline')).toBe(true);
    expect(video.hasAttribute('autoplay')).toBe(false);
    expect(video.getAttribute('preload')).toBe('none');
    expect(video.getAttribute('poster')).toBe(
      `${delivery}/so_0,c_limit,w_1280,h_1280,q_auto/posts/clip.jpg`
    );
    expect(video.getAttribute('width')).toBe('1920');
    expect(video.getAttribute('height')).toBe('1080');
    const source = video.querySelector('source')!;
    expect(source.getAttribute('src')).toBe(
      `${delivery}/c_limit,w_1280,h_1280/vc_h264,q_auto/posts/clip.mp4`
    );
    expect(source.getAttribute('type')).toBe('video/mp4');
    expect(rendered).not.toContain('shhh');
  });

  // `auto`: the poster's own shape wins once it loads. An iPhone's upright clip
  // may be stored as landscape, so the stored numbers only hold the place.
  it('holds the stored shape until the clip shows its own', async () => {
    const video = parse(await render([clip(720, 1280)])).querySelector(
      'video'
    )!;

    expect(video.getAttribute('style')).toBe('aspect-ratio: auto 720 / 1280');
  });

  it('has a name for a screen reader', async () => {
    const video = parse(await render([clip(720, 1280)])).querySelector(
      'video'
    )!;

    expect(video.getAttribute('aria-label')).toBe('Video');
  });

  it('shows one inside a list or a quote too', async () => {
    const shown = parse(
      await render([{ type: 'blockquote', content: [clip(640, 360)] }])
    );

    expect(shown.querySelectorAll('blockquote > video')).toHaveLength(1);
  });
});

describe('PostBody Products', () => {
  const picks = (...ids: string[]): Block => ({
    type: 'products',
    attrs: { items: ids.map((id) => ({ id, name: `Stored ${id}` })) },
  });

  it('shows a card and a Quick view button for each, in the order picked', async () => {
    readCatalog.mockResolvedValue([
      product('A', 'Alpha Deck'),
      product('B', 'Bravo Tee'),
    ]);
    cardStock.mockResolvedValue(sold('A'));

    const shown = parse(await render([picks('B', 'GONE', 'A')]));
    const buttons = [...shown.querySelectorAll('button.quick-view-trigger')];

    expect(
      buttons.map((button) => [
        button.getAttribute('data-product-id'),
        button.getAttribute('data-variation-id'),
        button.getAttribute('type'),
      ])
    ).toEqual([
      ['B', 'B-v', 'button'],
      ['A', 'A-v', 'button'],
    ]);
    // Outside the card's link, so a tap does not open the product page.
    expect(shown.querySelectorAll('a button')).toHaveLength(0);
    expect(shown.querySelectorAll('.product-card')).toHaveLength(2);
    expect(shown.textContent).toContain('Out of Stock');
    // The one the shop no longer has is left out, stored name and all.
    expect(shown.textContent).not.toContain('Stored');
  });

  it('makes one or two cards wide and lays more out in a grid', async () => {
    readCatalog.mockResolvedValue(['A', 'B', 'C'].map((id) => product(id, id)));
    cardStock.mockResolvedValue(sold());
    const shown = async (block: Block) => {
      const body = parse(await render([block]));
      return {
        grid: body.querySelector('.post-products')!.className,
        link: body.querySelector('.product-card a')!.className,
      };
    };

    expect((await shown(picks('A'))).link).toContain('sm:grid-cols-2');
    expect((await shown(picks('A', 'B'))).link).toContain('lg:grid-cols-2');
    const three = await shown(picks('A', 'B', 'C'));
    expect(three.link).not.toContain('grid-cols-2');
    // No more columns than cards, so no cell is left empty.
    expect(three.grid).toContain('md:grid-cols-3');
    expect(three.grid).not.toContain('grid-cols-4');
  });

  const styled = (style: 'swipe' | 'list', ...ids: string[]): Block => ({
    type: 'products',
    attrs: { items: ids.map((id) => ({ id, name: id })), style },
  });

  it('puts a swipe row on one line that scrolls sideways', async () => {
    readCatalog.mockResolvedValue(['A', 'B', 'C'].map((id) => product(id, id)));
    cardStock.mockResolvedValue(sold());

    const shown = parse(await render([styled('swipe', 'A', 'B', 'C')]));
    const row = shown.querySelector('.post-products')!;

    expect(row.className).toContain('overflow-x-auto');
    expect(row.className).not.toContain('grid');
    // Cards grow to fill a row too short to scroll.
    expect(row.firstElementChild!.className).toContain('sm:grow');
    expect(shown.querySelectorAll('.product-card')).toHaveLength(3);
    expect(shown.querySelectorAll('button.quick-view-trigger')).toHaveLength(3);
  });

  it('shows a swipe row of one or two as wide cards', async () => {
    readCatalog.mockResolvedValue([product('A', 'A'), product('B', 'B')]);
    cardStock.mockResolvedValue(sold());

    const shown = parse(await render([styled('swipe', 'A', 'B')]));
    const row = shown.querySelector('.post-products')!;

    expect(row.className).not.toContain('overflow-x-auto');
    expect(shown.querySelector('.product-card a')!.className).toContain(
      'lg:grid-cols-2'
    );
  });

  it('puts six in rows of three, so no cell is left empty', async () => {
    const ids = ['A', 'B', 'C', 'D', 'E', 'F'];
    readCatalog.mockResolvedValue(ids.map((id) => product(id, id)));
    cardStock.mockResolvedValue(sold());

    const grid = parse(await render([picks(...ids)])).querySelector(
      '.post-products'
    )!;

    expect(grid.className).toContain('md:grid-cols-3');
    expect(grid.className).not.toContain('grid-cols-4');
  });

  it('lists each with its photo, name, price, link and Quick view', async () => {
    readCatalog.mockResolvedValue([
      product('A', 'Alpha Deck'),
      product('B', 'Bravo Tee'),
    ]);
    cardStock.mockResolvedValue(sold('B'));

    const shown = parse(await render([styled('list', 'A', 'B')]));
    const rows = [...shown.querySelectorAll('ul.post-products > li')];

    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain('Alpha Deck');
    expect(rows[0].textContent).toContain('$');
    expect(rows[0].textContent).not.toContain('Out of Stock');
    expect(rows[1].textContent).toContain('Out of Stock');
    expect(rows[0].querySelector('a')!.getAttribute('href')).toBeTruthy();
    expect(rows[0].querySelector('img')!.getAttribute('alt')).toBe('');
    expect(
      rows[0]
        .querySelector('button.quick-view-trigger')!
        .getAttribute('data-product-id')
    ).toBe('A');
    // The same action as the cards, along the bottom of the row.
    const action = rows[0].querySelector('button.quick-view-trigger')!;
    expect(action.querySelector('[data-icon="peek"]')).not.toBeNull();
    expect(action.className).toContain('bottom-0');
    // A page-coloured edge reads as the same 2px line the cards have.
    expect(action.className).toContain('outline-(--surface-primary)');
    expect(rows[1].querySelector('[data-icon="notify"]')).not.toBeNull();
  });

  it('opens up the space between rows of cards', async () => {
    readCatalog.mockResolvedValue(['A', 'B', 'C'].map((id) => product(id, id)));
    cardStock.mockResolvedValue(sold());

    const grid = parse(await render([picks('A', 'B', 'C')])).querySelector(
      '.post-products'
    )!;

    expect(grid.className).toContain('gap-y-6');
  });
});

describe('PostBody events', () => {
  type Attrs = Extract<Block, { type: 'event' }>['attrs'];
  const event = (over: Partial<Attrs> = {}): Block => ({
    type: 'event',
    attrs: {
      name: 'Board art night',
      date: '2999-01-09',
      start: '14:00',
      end: '18:00',
      location: 'El Camino Skate Shop',
      description: 'Paint a deck.\nBring a friend.',
      url: 'https://example.com/signup',
      registrationRequired: true,
      photo: { mediaId: PHOTO, width: 1200, height: 800 },
      ...over,
    },
  });
  const shown = async (over: Partial<Attrs> = {}) => {
    const rendered = await render([event(over)]);
    const card = parse(rendered).querySelector('.post-event')!;
    const data = JSON.parse(
      card.querySelector('script[type="application/ld+json"]')!.textContent!
    );
    return { rendered, card, data };
  };
  const lines = (card: InstanceType<Window['Element']>) =>
    [...card.querySelectorAll('h2, p, dt, dd, a')].map((el) =>
      el.textContent?.trim()
    );

  it('shows everything that was said about it, and a sign-up link', async () => {
    const { card } = await shown();

    expect(lines(card)).toEqual([
      'Board art night',
      'Paint a deck.\nBring a friend.',
      'Registration required',
      'Date',
      'Wednesday, January 9, 2999',
      'Time',
      '2:00 PM – 6:00 PM',
      'Where',
      'El Camino Skate Shop',
      'Sign up',
    ]);
    expect(card.querySelector('time')!.getAttribute('datetime')).toBe(
      '2999-01-09'
    );
    const link = card.querySelector('a')!;
    expect(link.getAttribute('href')).toBe('https://example.com/signup');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    const picture = card.querySelector('img')!;
    expect(picture.getAttribute('src')).toBe(resized(PHOTO, 1200));
    expect(picture.getAttribute('alt')).toBe('Board art night');
  });

  it('opens a link to this site, or an email, where it is', async () => {
    for (const url of ['/shop/all', 'mailto:shop@example.com']) {
      const { card } = await shown({ url });
      expect(card.querySelector('a')!.getAttribute('target')).toBeNull();
    }
  });

  it('leaves out what was not said', async () => {
    const { card, data } = await shown({
      start: '',
      end: '',
      location: '',
      description: '',
      url: '',
      registrationRequired: false,
      photo: null,
    });

    expect(lines(card)).toEqual([
      'Board art night',
      'Date',
      'Wednesday, January 9, 2999',
    ]);
    expect(card.querySelectorAll('a, img')).toHaveLength(0);
    expect(data).toEqual({
      '@context': 'https://schema.org',
      '@type': 'Event',
      name: 'Board art night',
      startDate: '2999-01-09',
    });
  });

  it('says it has passed, and drops the sign-up link', async () => {
    const { card } = await shown({ date: '2000-01-01' });

    expect(card.textContent).toContain('This event has passed');
    expect(card.textContent).not.toContain('Sign up');
    expect(card.textContent).not.toContain('Registration required');
    expect(card.querySelectorAll('a')).toHaveLength(0);
  });

  it('gives search engines the shop’s address when it is at the shop', async () => {
    const { data } = await shown();

    expect(data).toEqual({
      '@context': 'https://schema.org',
      '@type': 'Event',
      name: 'Board art night',
      startDate: '2999-01-09T14:00',
      endDate: '2999-01-09T18:00',
      description: 'Paint a deck.\nBring a friend.',
      image: `https://www.elcaminoskateshop.com/media/${PHOTO}`,
      location: {
        '@type': 'Place',
        name: 'El Camino Skate Shop',
        address: {
          '@type': 'PostalAddress',
          streetAddress: '310 Water Street',
          addressLocality: 'Eau Claire',
          addressRegion: 'WI',
          postalCode: '54703',
          addressCountry: 'US',
        },
      },
    });
  });

  it('gives only the place’s name when it is somewhere else', async () => {
    const { data } = await shown({ location: 'Boyd Park' });

    expect(data.location).toEqual({ '@type': 'Place', name: 'Boyd Park' });
  });

  // An end that reads as earlier is past midnight, on a day we do not know.
  it('gives no end that is not after the start', async () => {
    const { data } = await shown({ start: '20:00', end: '01:00' });

    expect(data.startDate).toBe('2999-01-09T20:00');
    expect(data).not.toHaveProperty('endDate');
  });

  it('keeps markup typed as text as text, in the card and the data', async () => {
    const hostile = '</script><img src=x onerror=alert(1)>';
    const { rendered, card, data } = await shown({
      name: hostile,
      location: hostile,
      description: hostile,
      photo: null,
    });

    expect(card.querySelectorAll('img')).toHaveLength(0);
    expect(card.querySelector('h2')!.textContent).toBe(hostile);
    expect(data.name).toBe(hostile);
    expect(rendered).not.toContain('</script><img');
  });
});

describe('PostBody bands', () => {
  const words = (text: string): Block => ({
    type: 'paragraph',
    content: [{ type: 'text', text }],
  });
  const video: Block = {
    type: 'embed',
    attrs: { provider: 'youtube', id: 'x' },
  };

  const banded = async (blocks: Block[]) => {
    const container = await AstroContainer.create();
    return parse(
      await container.renderToString(PostBody, {
        props: { doc: { type: 'doc', content: blocks }, bands: true },
      })
    );
  };

  it('puts text in a column and a wide block outside it', async () => {
    const shown = await banded([words('before'), video, words('after')]);

    expect(shown.querySelectorAll('.post-column')).toHaveLength(2);
    expect(shown.querySelectorAll('.post-band-wide .post-embed')).toHaveLength(
      1
    );
    expect(shown.querySelector('.post-column .post-embed')).toBeNull();
  });

  it('holds a lone Product beside the text, as an upright card', async () => {
    readCatalog.mockResolvedValue([product('A', 'Alpha Deck')]);
    cardStock.mockResolvedValue(sold());

    const shown = await banded([
      words('about it'),
      {
        type: 'products',
        attrs: { items: [{ id: 'A', name: 'A' }], style: 'list' },
      },
    ]);
    const side = shown.querySelector('.post-band-side')!;

    expect(side.querySelectorAll('.product-card')).toHaveLength(1);
    expect(side.querySelector('.product-card a')!.className).not.toContain(
      'grid-cols-2'
    );
    expect(shown.querySelector('.post-band-wide')).toBeNull();
  });

  it('centres text between two filled cells, with no side column', async () => {
    const shown = await banded([words('only words')]);
    const band = shown.querySelector('.post-band-text')!;

    expect(band.querySelectorAll('.post-gutter')).toHaveLength(2);
    expect(band.querySelector('.post-band-side')).toBeNull();
    expect(band.classList.contains('has-held')).toBe(false);
  });

  /** The band's cells in the order a phone stacks them, gutters left out. */
  const cells = (shown: Awaited<ReturnType<typeof banded>>) =>
    [...shown.querySelector('.post-band-text.has-held')!.children]
      .map((el) => el.classList[0])
      .filter((name) => name !== 'post-gutter');

  // On a phone the date has to be seen before the words about it.
  it('puts a held event ahead of the text, and a Product after it', async () => {
    readCatalog.mockResolvedValue([product('A', 'Alpha Deck')]);
    cardStock.mockResolvedValue(sold());

    const jam = await banded([
      words('about it'),
      {
        type: 'event',
        attrs: {
          name: 'Jam',
          date: '2999-01-09',
          start: '',
          end: '',
          location: '',
          description: '',
          url: '',
          registrationRequired: false,
          photo: null,
        },
      },
    ]);
    const deck = await banded([
      words('about it'),
      { type: 'products', attrs: { items: [{ id: 'A', name: 'A' }] } },
    ]);

    expect(cells(jam)).toEqual(['post-band-side', 'post-band-main']);
    expect(cells(deck)).toEqual(['post-band-main', 'post-band-side']);
  });

  it('sets two photos side by side, each half the page wide', async () => {
    const photo: Block = {
      type: 'photo',
      attrs: { mediaId: PHOTO, width: 900, height: 600, alt: '', caption: '' },
    };

    const shown = await banded([photo, photo]);
    const pair = shown.querySelector('.post-pair')!;

    expect(pair.querySelectorAll('figure')).toHaveLength(2);
    expect(pair.querySelector('img')!.getAttribute('sizes')).toContain('50vw');
  });

  it('leaves a page that did not ask as it was', async () => {
    const shown = parse(await render([words('legal'), video]));

    expect(shown.querySelector('.post-bands, .post-column')).toBeNull();
    expect(
      shown.querySelectorAll('.post-body > p, .post-body > .post-embed')
    ).toHaveLength(2);
  });
});
