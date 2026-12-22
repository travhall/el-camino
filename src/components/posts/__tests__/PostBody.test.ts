/**
 * Render tests for PostBody (plan 258) via AstroContainer.
 *
 * @vitest-environment node
 *
 * The repo-wide happy-dom environment makes Vite treat `.astro` imports as
 * browser modules (stubs that throw), so this file opts into node and parses
 * the rendered string with its own happy-dom window.
 */
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { Window } from 'happy-dom';
import PostBody from '@/components/posts/PostBody.astro';
import type { Block, PostDoc } from '@/lib/posts/types';

const readCatalog = vi.fn();
const soldOutIds = vi.fn();
vi.mock('@/lib/posts/catalog', () => ({
  readCatalog: () => readCatalog(),
  soldOutIds: (products: unknown) => soldOutIds(products),
}));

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
  soldOutIds.mockResolvedValue(new Set());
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
    expect(all('img')).toHaveLength(2);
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

  it('frames a video with a link to it underneath', () => {
    const [youtube] = all('iframe');

    expect(youtube.getAttribute('src')).toBe(
      'https://www.youtube-nocookie.com/embed/abc123'
    );
    expect(youtube.getAttribute('title')).toBe('YouTube video');
    expect(youtube.getAttribute('loading')).toBe('lazy');
    expect(youtube.hasAttribute('allowfullscreen')).toBe(true);
    expect(youtube.getAttribute('referrerpolicy')).toBe(
      'strict-origin-when-cross-origin'
    );
    expect(youtube.parentElement?.getAttribute('style')).toContain(
      'aspect-ratio: 16/9'
    );

    const [link] = all('a');
    expect(link.textContent?.trim()).toBe('View on YouTube');
    expect(link.getAttribute('href')).toBe(
      'https://www.youtube.com/watch?v=abc123'
    );
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
  });

  it('narrows a vertical video', () => {
    const [youtube, tiktok] = all('iframe').map((el) => el.parentElement!);

    expect(youtube.classList.contains('post-embed-vertical')).toBe(false);
    expect(tiktok.classList.contains('post-embed-vertical')).toBe(true);
    expect(tiktok.getAttribute('style')).toContain('aspect-ratio: 9/16');
  });

  it('renders nothing for uploaded video blocks', () => {
    expect(html).not.toContain('secret-video');
    expect(all('video')).toHaveLength(0);
  });

  // `readCatalog` is empty when the catalog could not be read.
  it('renders nothing for Products when the catalog cannot be read', () => {
    expect(html).not.toContain('Secret Deck');
    expect(html).not.toContain('ITEM1');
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
    soldOutIds.mockResolvedValue(new Set(['A']));

    const shown = parse(await render([picks('B', 'GONE', 'A')]));
    const buttons = [...shown.querySelectorAll('button.post-quick-view')];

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
    expect(shown.querySelectorAll('a button.post-quick-view')).toHaveLength(0);
    expect(shown.querySelectorAll('.product-card')).toHaveLength(2);
    expect(shown.textContent).toContain('Sold Out');
    // The one the shop no longer has is left out, stored name and all.
    expect(shown.textContent).not.toContain('Stored');
  });

  it('keeps one card narrow and lays several out in a grid', async () => {
    readCatalog.mockResolvedValue([product('A', 'A'), product('B', 'B')]);
    soldOutIds.mockResolvedValue(new Set());
    const layout = async (block: Block) =>
      parse(await render([block])).querySelector('.post-products')!.className;

    expect(await layout(picks('A'))).toContain('max-w-96');
    expect(await layout(picks('A', 'B'))).toContain('grid-cols-2');
  });
});
