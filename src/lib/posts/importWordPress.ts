/**
 * Copies the shop's posts and legal pages from WordPress into the post store.
 * Running it again adds only what is missing. Whatever it cannot carry over is
 * named in `problems`, on that run and on every later one.
 */
import { getStore } from '@netlify/blobs';
import {
  HTMLElement,
  parse,
  TextNode,
  type Node as HtmlNode,
} from 'node-html-parser';
import type { WordPressComRawPost } from '@/lib/wordpress/types';
import { parseEmbedUrl } from './embeds';
import { saveImage, sniffImageType } from './media';
import { createPost, getPost, publishPost, rebuildIndex } from './store';
import {
  SECTIONS,
  type Block,
  type Inline,
  type Mark,
  type PostContent,
  type PostDoc,
  type Tag,
} from './types';
import { isHref, isTagSlug, parsePostContent, CITE_MAX } from './validate';

const SITE = 'https://elcaminoskateshop.wordpress.com';
const API =
  'https://public-api.wordpress.com/rest/v1.1/sites/elcaminoskateshop.wordpress.com/posts?number=100&fields=ID,title,date,modified,excerpt,content,slug,post_thumbnail,author,categories,tags';
const API_TIMEOUT_MS = 8000;
const IMAGE_TIMEOUT_MS = 10_000;
const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
const MAX_REDIRECTS = 3;
/** For an image whose size WordPress does not say. */
const DEFAULT_SIZE = { width: 1200, height: 800 };
// The validator's limits: past them it refuses the whole post.
const MAX_SUMMARY = 1000;
const MAX_CAPTION = 1000;
const MAX_TAGS = 50;
const MAX_TAG_NAME = 100;
const MAX_PIXELS = 100_000;

// As browsers collapse it. Not `\s`, which would take non-breaking spaces too.
const SPACE = /[ \t\n\r\f]+/g;
// `pre` is parsed like any element, so its text and links are not lost.
const PARSE = {
  blockTextElements: { script: true, style: true, noscript: true },
};
const BOLD = new Set(['strong', 'b']);
const ITALIC = new Set(['em', 'i', 'cite']);
/** Wrappers that add nothing to the text and do not break it. */
const PLAIN = new Set([
  'span',
  'font',
  'abbr',
  'time',
  'bdi',
  'bdo',
  'wbr',
  'thead',
  'tbody',
  'tfoot',
]);
/** Formatting the editor does not have: the text stays, the look is lost. */
const UNSTYLED = new Set([
  'u',
  's',
  'strike',
  'del',
  'ins',
  'sup',
  'sub',
  'code',
  'kbd',
  'mark',
  'small',
  'big',
  'q',
  'var',
  'samp',
]);
/** Wrappers whose contents start and end a paragraph. */
const WRAPPERS = new Set([
  'p',
  'div',
  'section',
  'article',
  'main',
  'aside',
  'header',
  'footer',
  'nav',
  'center',
  'address',
  'picture',
  'figcaption',
  'caption',
]);
/** Say nothing and show nothing. */
const INVISIBLE = new Set(['source', 'link', 'meta', 'col', 'colgroup']);

/** An image that will not import however often it is tried. */
export class UnusableImage extends Error {}

type AddImage = (
  src: string
) => Promise<{ mediaId: string; width: number; height: number }>;

const tagOf = (node: HtmlNode): string =>
  node instanceof HTMLElement ? (node.rawTagName ?? '').toLowerCase() : '';

const collapse = (text: string) => text.replace(/\s+/g, ' ').trim();

/** WordPress HTML as one line of plain text. */
const plain = (html: string) =>
  collapse(parse(html.replace(/<br\s*\/?>|<\/p>/gi, ' $&')).text);

const marksKey = (node: Inline) =>
  node.type === 'text' ? JSON.stringify(node.marks ?? []) : '';

/**
 * A line as a browser would show it: single spaces, none beside a break, no
 * breaks at either end, neighbouring text of one style joined. Empty if there
 * is nothing to read.
 */
function tidy(line: Inline[]): Inline[] {
  const out: Inline[] = [];
  const trimEnd = () => {
    const last = out.at(-1);
    if (last?.type !== 'text') return;
    last.text = last.text.replace(/ $/, '');
    if (!last.text) out.pop();
  };
  for (const node of line) {
    if (node.type === 'hardBreak') {
      trimEnd();
      out.push(node);
      continue;
    }
    const last = out.at(-1);
    let text = node.text.replace(SPACE, ' ');
    if (last?.type !== 'text' || last.text.endsWith(' ')) {
      text = text.replace(/^ /, '');
    }
    if (!text) continue;
    if (last?.type === 'text' && marksKey(last) === marksKey(node)) {
      last.text += text;
    } else {
      out.push({ ...node, text });
    }
  }
  trimEnd();
  while (out[0]?.type === 'hardBreak') out.shift();
  while (out.at(-1)?.type === 'hardBreak') {
    out.pop();
    trimEnd();
  }
  const readable = out.some((n) => n.type === 'text' && n.text.trim());
  return readable ? out : [];
}

/** `data-orig-size`, else `width` and `height`, if they are whole pixels. */
function writtenSize(img: HTMLElement) {
  const pixels = (value: string | undefined) => {
    const n = Number(value);
    return Number.isInteger(n) && n >= 1 && n <= MAX_PIXELS ? n : null;
  };
  for (const [w, h] of [
    (img.getAttribute('data-orig-size') ?? '').split(','),
    [img.getAttribute('width'), img.getAttribute('height')],
  ]) {
    const width = pixels(w);
    const height = pixels(h);
    if (width && height) return { width, height };
  }
  return null;
}

/** Start and end times and playlists are not part of a stored embed. */
function lostSettings(address: string): string[] {
  if (!URL.canParse(address, SITE)) return [];
  const { searchParams, hash } = new URL(address, SITE);
  const lost = ['start', 'end', 't', 'list']
    .filter((name) => searchParams.has(name))
    .map((name) => `${name}=${searchParams.get(name)}`);
  if (hash.startsWith('#t=')) lost.push(hash.slice(1));
  return lost;
}

/** Text alignment and floated pictures, which the editor does not have. */
function lostAlignment(el: HTMLElement): string | null {
  // On a picture, `align` left or right floats it rather than aligning text.
  const float =
    /(?:^|;)\s*float\s*:\s*(left|right)/i.exec(
      el.getAttribute('style') ?? ''
    )?.[1] ??
    (tagOf(el) === 'img'
      ? /^(left|right)$/i.exec(el.getAttribute('align') ?? '')?.[1]
      : undefined) ??
    ['left', 'right'].find((side) => el.classList.contains(`align${side}`));
  if (float) return `floated ${float.toLowerCase()}`;
  // A wrapper that only centres an embed or a picture has nothing to align.
  if (!el.text.trim()) return null;
  const side =
    tagOf(el) === 'center'
      ? 'center'
      : (['center', 'right', 'justify'].find((name) =>
          el.classList.contains(`has-text-align-${name}`)
        ) ??
        /text-align\s*:\s*(center|right|justify)/i.exec(
          el.getAttribute('style') ?? ''
        )?.[1] ??
        /^(center|right|justify)$/i.exec(el.getAttribute('align') ?? '')?.[1]);
  return side ? `text aligned ${side.toLowerCase()}` : null;
}

/**
 * The shop's own blocks (`WordPressBlockParser.astro`) keep their data in
 * attributes and comments, so they convert to nothing. Names one, with its SKUs.
 * `source` is the element as written: the parser drops comments.
 */
function shopBlock(el: HTMLElement, source: string): string | null {
  const has = (...names: string[]) =>
    names.every((name) => el.getAttribute(`data-${name}`) !== undefined);
  /** `data-x="v"` on an element, or `<!-- data-x="v" -->` or `data-x: v`. */
  const value = (name: string) => {
    const found = new RegExp(
      `data-${name}["']?\\s*[=:]\\s*(?:"([^"]*)"|'([^']*)'|([^\\s">]+))`,
      'i'
    ).exec(source);
    return collapse(found?.[1] ?? found?.[2] ?? found?.[3] ?? '');
  };
  const list = (label: string, name: string) => {
    const items = value(name).split(',').map(collapse).filter(Boolean);
    return items.length ? ` (${label} ${items.join(', ')})` : '';
  };
  const titled = (what: string, name: string) =>
    value(name) ? `${what} "${value(name)}"` : what;

  if (
    el.classList.contains('wp-block-product-showcase') ||
    has('product-skus') ||
    has('product-ids')
  ) {
    const products =
      list('SKUs', 'product-skus') || list('product IDs', 'product-ids');
    return `product showcase block${products}`;
  }
  if (el.classList.contains('wp-block-event') || has('title', 'date')) {
    return `${titled('event block', 'title')}${list('SKUs', 'featured-products')}`;
  }
  if (el.classList.contains('wp-block-team-member') || has('name', 'role')) {
    return `${titled('team member block', 'name')}${list('SKUs', 'favorite-products')}`;
  }
  return null;
}

export async function convertWordPressHtml(
  html: string,
  addImage: AddImage
): Promise<{ doc: PostDoc; unconverted: string[] }> {
  const unconverted = new Set<string>();
  const report = (what: string) => void unconverted.add(what);

  /** The blocks of a run of sibling nodes, `marks` applying to their text. */
  async function convert(
    nodes: HtmlNode[],
    marks: Mark[] = []
  ): Promise<Block[]> {
    const blocks: Block[] = [];
    let line: Inline[] = [];

    const flush = () => {
      const content = tidy(line);
      line = [];
      if (content.length) blocks.push({ type: 'paragraph', content });
    };
    const add = (...more: Block[]) => {
      flush();
      blocks.push(...more);
    };
    const write = (text: string, styles: Mark[]) => {
      if (!text) return;
      line.push({
        type: 'text',
        text,
        ...(styles.length && { marks: styles }),
      });
    };
    const visitAll = async (children: HtmlNode[], styles: Mark[]) => {
      for (const child of children) await visit(child, styles);
    };
    const paragraphs = async (el: HTMLElement, styles: Mark[]) => {
      flush();
      await visitAll(el.childNodes, styles);
      flush();
    };
    const styled = (styles: Mark[], mark: Mark) =>
      styles.some((m) => m.type === mark.type) ? styles : [...styles, mark];
    const reportAlignment = (el: HTMLElement) => {
      const alignment = lostAlignment(el);
      if (alignment) report(alignment);
    };
    /** Only text can be a link. */
    const reportLink = (styles: Mark[], on: string) => {
      const link = styles.find((mark) => mark.type === 'link');
      if (link) report(`link on ${on} to ${link.attrs.href}`);
    };
    /** The embed for a video or social address, if it has one. */
    function embedded(address: string, styles: Mark[]): Block | null {
      const embed = parseEmbedUrl(address);
      // `videoseries` is a YouTube playlist, not a video with that id.
      if (!embed || embed.id === 'videoseries') return null;
      for (const setting of lostSettings(address)) {
        report(`video setting ${setting} of ${address}`);
      }
      reportLink(styles, 'an embed');
      return { type: 'embed', attrs: embed };
    }

    async function visit(node: HtmlNode, styles: Mark[]): Promise<void> {
      if (node instanceof TextNode) return write(node.text, styles);
      if (!(node instanceof HTMLElement)) return;
      const tag = tagOf(node);
      if (node.getAttribute('style')?.includes('background-image')) {
        report('background image');
      }
      reportAlignment(node);
      const own = shopBlock(node, html.slice(...node.range));
      if (own) report(own);

      if (tag === 'br') {
        line.push({ type: 'hardBreak' });
      } else if (BOLD.has(tag)) {
        await visitAll(node.childNodes, styled(styles, { type: 'bold' }));
      } else if (ITALIC.has(tag)) {
        await visitAll(node.childNodes, styled(styles, { type: 'italic' }));
      } else if (tag === 'a') {
        await anchor(node, styles);
      } else if (PLAIN.has(tag)) {
        await visitAll(node.childNodes, styles);
      } else if (UNSTYLED.has(tag)) {
        report(tag);
        await visitAll(node.childNodes, styles);
      } else if (WRAPPERS.has(tag)) {
        if (node.classList.contains('wp-block-columns')) {
          report('columns layout');
        }
        await paragraphs(node, styles);
      } else if (/^h[1-6]$/.test(tag)) {
        await heading(node, tag <= 'h2' ? 2 : 3, styles);
      } else if (tag === 'ul' || tag === 'ol') {
        await list(node, tag, styles);
      } else if (tag === 'blockquote') {
        await quote(node, styles);
      } else if (tag === 'hr') {
        add({ type: 'horizontalRule' });
      } else if (tag === 'figure') {
        await figure(node, styles);
      } else if (tag === 'img') {
        await image(node, styles);
      } else if (tag === 'iframe') {
        frame(node, styles);
      } else if (tag === 'table') {
        report('table');
        await paragraphs(node, styles);
      } else if (tag === 'tr') {
        if (line.length) line.push({ type: 'hardBreak' });
        await visitAll(node.childNodes, styles);
      } else if (tag === 'td' || tag === 'th') {
        if (line.length) write(' ', []);
        await visitAll(node.childNodes, styles);
      } else if (tag === 'pre') {
        preformatted(node);
      } else if (!INVISIBLE.has(tag)) {
        const src = node.getAttribute('src');
        report(src ? `${tag} ${src}` : tag);
        // Code is not text.
        if (tag !== 'script' && tag !== 'style' && tag !== 'noscript') {
          await paragraphs(node, styles);
        }
      }
    }

    async function anchor(el: HTMLElement, styles: Mark[]) {
      const href = el.getAttribute('href')?.trim();
      if (href === undefined) return visitAll(el.childNodes, styles);
      if (!el.text.trim() && !el.querySelector('img, iframe')) {
        report(`link without text to ${href}`);
      }
      if (!isHref(href)) {
        report(`link to ${href}`);
        return visitAll(el.childNodes, styles);
      }
      await visitAll(
        el.childNodes,
        styled(styles, { type: 'link', attrs: { href } })
      );
    }

    async function heading(el: HTMLElement, level: 2 | 3, styles: Mark[]) {
      const inner = await convert(el.childNodes, styles);
      const content = inner
        .flatMap((block) =>
          block.type === 'paragraph'
            ? [{ type: 'hardBreak' } as const, ...(block.content ?? [])]
            : []
        )
        .slice(1);
      flush();
      if (content.length) {
        blocks.push({ type: 'heading', attrs: { level }, content });
      }
      blocks.push(...inner.filter((block) => block.type !== 'paragraph'));
    }

    async function list(el: HTMLElement, tag: 'ul' | 'ol', styles: Mark[]) {
      if (tag === 'ol') {
        for (const name of ['start', 'reversed', 'type']) {
          const value = el.getAttribute(name);
          if (value !== undefined) report(`ordered list ${name}="${value}"`);
        }
      }
      const items = [];
      for (const child of el.childNodes) {
        const isItem = tagOf(child) === 'li';
        // Only an item's children are converted, so look at it here.
        if (isItem) reportAlignment(child as HTMLElement);
        const value = isItem && (child as HTMLElement).getAttribute('value');
        if (value) report(`list item value="${value}"`);
        const content = await convert(
          isItem ? child.childNodes : [child],
          styles
        );
        if (content.length) {
          items.push({ type: 'listItem' as const, content });
        }
      }
      flush();
      if (!items.length) return;
      const type = tag === 'ul' ? 'bulletList' : 'orderedList';
      blocks.push({ type, content: items });
    }

    async function quote(el: HTMLElement, styles: Mark[]) {
      // Instagram and TikTok embeds arrive as a quote their script replaces.
      const social =
        el.getAttribute('data-instgrm-permalink') ??
        (el.classList.contains('tiktok-embed')
          ? el.getAttribute('cite')
          : undefined);
      const embed = social ? embedded(social, styles) : null;
      if (embed) return add(embed);

      const by = el.querySelector(':scope > cite');
      const cite = by?.textContent?.trim().slice(0, CITE_MAX);
      by?.remove();
      const content = await convert(el.childNodes, styles);
      if (content.length) {
        add({ type: 'blockquote', ...(cite && { attrs: { cite } }), content });
      }
    }

    async function figure(el: HTMLElement, styles: Mark[]) {
      // WordPress leaves a link it could not embed as text.
      const unframed =
        el.classList.contains('wp-block-embed') && !el.querySelector('iframe');
      const url = unframed
        ? collapse(el.querySelector('.wp-block-embed__wrapper')?.text ?? '')
        : '';
      const embed = url ? embedded(url, styles) : null;
      const captions = el.childNodes.filter(
        (child): child is HTMLElement => tagOf(child) === 'figcaption'
      );
      const inner: Block[] = embed
        ? [embed]
        : await convert(
            el.childNodes.filter((child) => tagOf(child) !== 'figcaption'),
            styles
          );
      if (unframed && !inner.some((block) => block.type === 'embed')) {
        report(`embed ${url.slice(0, 200)}`);
      }

      const photos = inner.filter((block) => block.type === 'photo');
      const caption = collapse(captions.map((c) => c.text).join(' '));
      if (photos.length === 1 && caption && caption.length <= MAX_CAPTION) {
        // A caption is plain text.
        for (const c of captions) {
          for (const el of [c, ...c.querySelectorAll('*')]) reportAlignment(el);
          for (const a of c.querySelectorAll('a[href]')) {
            report(`link in a caption to ${a.getAttribute('href')}`);
          }
          if (c.querySelector('strong, b, em, i')) {
            report('formatting in a caption');
          }
        }
        photos[0].attrs.caption = caption;
        add(...inner);
      } else {
        add(...inner, ...(await convert(captions, styles)));
      }
    }

    async function image(el: HTMLElement, styles: Mark[]) {
      const alt = el.getAttribute('alt') ?? '';
      // Emoji come as pictures of themselves.
      if (
        el.classList.contains('wp-smiley') ||
        el.classList.contains('emoji')
      ) {
        return write(alt, styles);
      }
      const src =
        el.getAttribute('data-orig-file') ?? el.getAttribute('src') ?? '';
      if (!src) return report('image without an address');
      const url = URL.canParse(src, SITE) ? new URL(src, SITE).href : src;

      let added;
      try {
        added = await addImage(url);
      } catch (error) {
        if (!(error instanceof UnusableImage)) throw error;
        return report(`image ${url.slice(0, 200)} (${error.message})`);
      }
      reportLink(styles, 'an image');
      if (alt.length > MAX_CAPTION) report('long alt text, cut');
      add({
        type: 'photo',
        attrs: {
          mediaId: added.mediaId,
          ...(writtenSize(el) ?? {
            width: added.width,
            height: added.height,
          }),
          alt: alt.slice(0, MAX_CAPTION),
          caption: '',
        },
      });
    }

    function frame(el: HTMLElement, styles: Mark[]) {
      const src = el.getAttribute('src') ?? el.getAttribute('data-src') ?? '';
      const embed = embedded(src, styles);
      if (embed) return add(embed);
      reportLink(styles, 'a frame');
      report(`iframe ${src}`);
    }

    function preformatted(el: HTMLElement) {
      report('pre');
      const lines = parse(el.innerHTML.replace(/<br\s*\/?>/gi, '\n')).text;
      flush();
      for (const [i, text] of lines.split('\n').entries()) {
        if (i) line.push({ type: 'hardBreak' });
        write(text, []);
      }
      flush();
    }

    await visitAll(nodes, marks);
    flush();
    return blocks;
  }

  const content = await convert(parse(html, PARSE).childNodes);
  return {
    doc: { type: 'doc', content },
    unconverted: [...unconverted],
  };
}

interface Problem {
  slug: string;
  reason: string;
}

export interface ImportResult {
  created: number;
  skipped: number;
  problems: Problem[];
}

type RawItem = WordPressComRawPost & {
  post_thumbnail?: { URL?: string; width?: number; height?: number } | null;
};

type Note = (reason: string) => void;

const importStore = () =>
  getStore({ name: 'site-content-settings', consistency: 'strong' });

// What could not be carried over, kept per post: a later run skips the post,
// and must still be able to say it.
const notesKey = (id: string) => `wordpress-import-notes/${id}`;

const keptNotes = async (id: string): Promise<string[]> =>
  (await importStore().get(notesKey(id), { type: 'json' })) ?? [];

const keepNotes = async (id: string, notes: string[]): Promise<void> => {
  await importStore().setJSON(notesKey(id), notes);
};

async function readList(
  fetcher: typeof fetch,
  what: 'posts' | 'pages',
  problems: Problem[]
): Promise<RawItem[]> {
  const response = await fetcher(what === 'pages' ? `${API}&type=page` : API, {
    signal: AbortSignal.timeout(API_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`WordPress ${what}: HTTP ${response.status}`);
  }
  const data = (await response.json()) as { found?: number; posts?: RawItem[] };
  if (!Array.isArray(data.posts)) {
    throw new Error(`WordPress ${what}: not a list`);
  }
  if ((data.found ?? 0) > data.posts.length) {
    problems.push({
      slug: what,
      reason: `WordPress has ${data.found} ${what} and only ${data.posts.length} were read`,
    });
  }
  return data.posts;
}

/**
 * Whether this is where WordPress keeps the shop's images. Addresses come from
 * post HTML and the server fetches them, so nothing else is ever asked for.
 */
function isWordPressImage(address: string): boolean {
  if (!URL.canParse(address)) return false;
  const { protocol, hostname, port } = new URL(address);
  return (
    protocol === 'https:' &&
    !port &&
    (hostname === new URL(SITE).hostname ||
      hostname.endsWith('.files.wordpress.com') ||
      /^i[0-2]\.wp\.com$/.test(hostname))
  );
}

/** The body, given up as soon as it is known to be over the limit. */
async function readCapped(response: Response): Promise<Uint8Array> {
  const tooBig = () => new UnusableImage('larger than 20 MB');
  const reader = response.body?.getReader();
  if (Number(response.headers.get('content-length')) > MAX_IMAGE_BYTES) {
    await reader?.cancel();
    throw tooBig();
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_IMAGE_BYTES) {
      await reader.cancel();
      throw tooBig();
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

async function download(
  fetcher: typeof fetch,
  src: string
): Promise<Uint8Array> {
  // One time limit for every redirect and the whole body.
  const signal = AbortSignal.timeout(IMAGE_TIMEOUT_MS);
  let address = src;
  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects++) {
    if (!isWordPressImage(address)) {
      throw new UnusableImage('not a WordPress image');
    }
    // By hand, so that each address is checked before it is asked for.
    const response = await fetcher(address, { signal, redirect: 'manual' });
    const { status } = response;
    const location = response.headers.get('location');
    if (status >= 300 && status < 400 && location) {
      address = new URL(location, address).href;
      continue;
    }
    // Too many requests and server errors may pass; the rest will not.
    if (status >= 400 && status < 500 && status !== 429) {
      throw new UnusableImage(`HTTP ${status}`);
    }
    if (!response.ok) throw new Error(`HTTP ${status}`);
    return readCapped(response);
  }
  throw new UnusableImage('too many redirects');
}

/** Downloads each image once a run; the store names it by its bytes. */
function imageAdder(fetcher: typeof fetch): AddImage {
  const added = new Map<string, string>();
  return async (src) => {
    let mediaId = added.get(src);
    if (!mediaId) {
      const bytes = await download(fetcher, src).catch((error: Error) => {
        if (error instanceof UnusableImage) throw error;
        throw new Error(`Could not download ${src}: ${error.message}`);
      });
      if (!sniffImageType(bytes)) {
        throw new UnusableImage('not a JPEG, PNG or WebP image');
      }
      mediaId = await saveImage(bytes);
      added.set(src, mediaId);
    }
    return { mediaId, ...DEFAULT_SIZE };
  };
}

/** The tags the store can hold. */
function tagsOf(item: RawItem, note: Note): Tag[] {
  const tags: Tag[] = [];
  for (const [key, raw] of Object.entries(item.tags ?? {})) {
    const name = plain(raw.name || key);
    if (!name) continue;
    const slug = raw.slug ?? '';
    if (
      tags.length < MAX_TAGS &&
      name.length <= MAX_TAG_NAME &&
      isTagSlug(slug)
    ) {
      tags.push({ name, slug });
    } else {
      note(`Tag not kept: ${name}`);
    }
  }
  return tags;
}

/**
 * WordPress categories as our section and "featured". A post has one section:
 * Classic Vid wins, then the first in our list, and Shop News only when there
 * is no other.
 */
function filedUnder(item: RawItem, note: Note) {
  const slugs = new Set<string>();
  const known = new Set<string>([
    ...SECTIONS.map(({ slug }) => slug),
    'news',
    'featured',
    'uncategorized',
  ]);
  for (const [name, { slug = '' }] of Object.entries(item.categories ?? {})) {
    slugs.add(slug);
    if (!known.has(slug)) note(`Category not kept: ${name}`);
  }
  if (slugs.has('news')) slugs.add('shop-news');
  const filed = SECTIONS.filter(({ slug }) => slugs.has(slug));
  const [chosen = SECTIONS[0], other] = [
    filed.find(({ slug }) => slug === 'classic-vid'),
    ...filed.filter(
      ({ slug }) => slug !== 'classic-vid' && slug !== 'shop-news'
    ),
    filed.find(({ slug }) => slug === 'shop-news'),
  ].filter((section) => section !== undefined);
  if (other) {
    const both = filed.map(({ name }) => name).join(' and ');
    note(`It is in both ${both}; imported as ${chosen.name}`);
  }
  return { section: chosen.slug, featured: slugs.has('featured') };
}

async function contentOf(
  item: RawItem,
  addImage: AddImage,
  note: Note
): Promise<PostContent> {
  const { doc, unconverted } = await convertWordPressHtml(
    item.content ?? '',
    addImage
  );
  for (const what of unconverted) note(`Not converted: ${what}`);

  let summary = plain(item.excerpt ?? '');
  if (summary.length > MAX_SUMMARY) {
    summary = summary.slice(0, MAX_SUMMARY);
    note(`The summary was cut to ${MAX_SUMMARY} characters`);
  }

  const filed = filedUnder(item, note);
  const tags = tagsOf(item, note);

  let cover: PostContent['cover'] = null;
  const thumbnail = item.post_thumbnail;
  if (thumbnail?.URL) {
    try {
      const { mediaId, width, height } = await addImage(thumbnail.URL);
      cover = {
        mediaId,
        width: thumbnail.width || width,
        height: thumbnail.height || height,
      };
    } catch (error) {
      if (!(error instanceof UnusableImage)) throw error;
      note(`Cover not imported: ${thumbnail.URL} (${error.message})`);
    }
  }

  return {
    title: plain(item.title ?? ''),
    doc,
    ...filed,
    event: tags.some((tag) => tag.slug === 'event'),
    tags,
    summary,
    cover,
  };
}

export async function importFromWordPress(
  fetcher: typeof fetch = fetch
): Promise<ImportResult> {
  const problems: Problem[] = [];
  // Both lists before anything is written.
  const posts = await readList(fetcher, 'posts', problems);
  const pages = await readList(fetcher, 'pages', problems);
  const items = [
    ...posts.map((item) => ({ kind: 'post' as const, item })),
    ...pages.map((item) => ({ kind: 'page' as const, item })),
  ];

  const addImage = imageAdder(fetcher);
  let created = 0;
  let skipped = 0;
  let unlisted = false;

  for (const { kind, item } of items) {
    const id = `wp-${item.ID}`;
    const slug = item.slug || id;
    /** What this post's copy lacks, and why it failed if it did. */
    const reasons: string[] = [];
    const note: Note = (reason) => void reasons.push(reason);

    const publish = async (etag: string) => {
      const result = await publishPost(
        id,
        etag,
        item.date,
        // Or every post would say it changed on the day it was imported.
        item.modified ?? item.date
      );
      if (!result.ok) {
        throw new Error(`Saved but not published (${result.reason})`);
      }
      created++;
      if (!result.indexed) unlisted = true;
      if (item.slug && result.post.slug !== item.slug) {
        note(
          `Its address is now ${result.post.slug}: another one already uses ${item.slug}`
        );
        await keepNotes(id, reasons);
      }
    };

    try {
      const existing = await getPost(id);
      if (existing) {
        reasons.push(...(await keptNotes(id)));
        // A run that stopped half way left it unpublished.
        const { publishedAt, trashedAt } = existing.post;
        if (publishedAt || trashedAt) skipped++;
        else await publish(existing.etag);
        continue;
      }

      const parsed = parsePostContent(await contentOf(item, addImage, note));
      if (!parsed.ok) throw new Error(parsed.error);
      // Before the post: a run stopped right after it must still know this.
      await keepNotes(id, reasons);
      const made = await createPost({
        id,
        kind,
        slug: item.slug,
        author: item.author?.name || item.author?.login || 'El Camino',
        content: parsed.content,
      });
      if (made) await publish(made.etag);
      else skipped++;
    } catch (error) {
      console.error(`[import] ${id} failed:`, error);
      note(error instanceof Error ? error.message : String(error));
    } finally {
      problems.push(...reasons.map((reason) => ({ slug, reason })));
    }
  }

  // A skipped post may be one a stopped run published but never listed.
  if (unlisted || skipped) {
    try {
      await rebuildIndex();
    } catch (error) {
      console.error('[import] Could not rebuild the post list:', error);
      problems.push({
        slug: 'post list',
        reason:
          'The imported posts are saved but the list of posts could not be updated. Run the import again.',
      });
    }
  }

  return { created, skipped, problems };
}

export interface ImportReport extends ImportResult {
  at: string;
}

const REPORT = 'wordpress-import';

/** Kept so the setup page can show it after the redirect. */
export async function saveImportReport(result: ImportResult): Promise<void> {
  await importStore().setJSON(REPORT, {
    ...result,
    at: new Date().toISOString(),
  });
}

export async function readImportReport(): Promise<ImportReport | null> {
  try {
    return await importStore().get(REPORT, { type: 'json' });
  } catch (error) {
    console.error('[import] Could not read the last report:', error);
    return null;
  }
}
