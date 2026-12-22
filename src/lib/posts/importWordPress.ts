/**
 * Copies the shop's posts and legal pages from WordPress into the post store.
 * Running it again adds only what is missing. Whatever it cannot carry over is
 * named in `problems`.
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
import type { Block, Inline, Mark, PostContent, PostDoc, Tag } from './types';
import { isHref, isTagSlug, parsePostContent } from './validate';

const SITE = 'https://elcaminoskateshop.wordpress.com';
const API =
  'https://public-api.wordpress.com/rest/v1.1/sites/elcaminoskateshop.wordpress.com/posts?number=100&fields=ID,title,date,excerpt,content,slug,post_thumbnail,author,categories,tags';
const API_TIMEOUT_MS = 8000;
const IMAGE_TIMEOUT_MS = 10_000;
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

    async function visit(node: HtmlNode, styles: Mark[]): Promise<void> {
      if (node instanceof TextNode) return write(node.text, styles);
      if (!(node instanceof HTMLElement)) return;
      const tag = tagOf(node);
      if (node.getAttribute('style')?.includes('background-image')) {
        report('background image');
      }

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
        frame(node);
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
      const embed = social ? parseEmbedUrl(social) : null;
      if (embed) return add({ type: 'embed', attrs: embed });

      const content = await convert(el.childNodes, styles);
      if (content.length) add({ type: 'blockquote', content });
    }

    async function figure(el: HTMLElement, styles: Mark[]) {
      // WordPress leaves a link it could not embed as text.
      const unframed =
        el.classList.contains('wp-block-embed') && !el.querySelector('iframe');
      const url = unframed
        ? collapse(el.querySelector('.wp-block-embed__wrapper')?.text ?? '')
        : '';
      const embed = url ? parseEmbedUrl(url) : null;
      const captions = el.childNodes.filter(
        (child): child is HTMLElement => tagOf(child) === 'figcaption'
      );
      const inner: Block[] = embed
        ? [{ type: 'embed', attrs: embed }]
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
        return report(`image ${url} (${error.message})`);
      }
      const link = styles.find((mark) => mark.type === 'link');
      if (link) report(`link on an image to ${link.attrs.href}`);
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

    function frame(el: HTMLElement) {
      const src = el.getAttribute('src') ?? el.getAttribute('data-src') ?? '';
      const embed = parseEmbedUrl(src);
      // `videoseries` is a YouTube playlist, not a video with that id.
      if (!embed || embed.id === 'videoseries') return report(`iframe ${src}`);
      add({ type: 'embed', attrs: embed });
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

/** Downloads each image once a run; the store names it by its bytes. */
function imageAdder(fetcher: typeof fetch): AddImage {
  const added = new Map<string, string>();
  return async (src) => {
    let mediaId = added.get(src);
    if (!mediaId) {
      if (!/^https?:\/\//i.test(src)) {
        throw new UnusableImage('not a web address');
      }
      const response = await fetcher(src, {
        signal: AbortSignal.timeout(IMAGE_TIMEOUT_MS),
      }).catch((error: Error) => {
        throw new Error(`Could not download ${src}: ${error.message}`);
      });
      const { status } = response;
      // Too many requests and server errors may pass; the rest will not.
      if (status >= 400 && status < 500 && status !== 429) {
        throw new UnusableImage(`HTTP ${status}`);
      }
      if (!response.ok) {
        throw new Error(`Could not download ${src}: HTTP ${status}`);
      }
      const bytes = new Uint8Array(await response.arrayBuffer());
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

/** WordPress categories as our section and "featured". */
function filedUnder(item: RawItem, note: Note) {
  const slugs = new Set<string>();
  for (const [name, { slug = '' }] of Object.entries(item.categories ?? {})) {
    slugs.add(slug);
    const known = [
      'shop-news',
      'news',
      'classic-vid',
      'featured',
      'uncategorized',
    ];
    if (!known.includes(slug)) note(`Category not kept: ${name}`);
  }
  const classic = slugs.has('classic-vid');
  if (classic && (slugs.has('shop-news') || slugs.has('news'))) {
    note('It is in both Shop News and Classic Vid; imported as Classic Vid');
  }
  return {
    section: classic ? ('classic-vid' as const) : ('shop-news' as const),
    featured: slugs.has('featured'),
  };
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
    const note: Note = (reason) => problems.push({ slug, reason });

    const publish = async (etag: string) => {
      const result = await publishPost(id, etag, item.date);
      if (!result.ok) {
        throw new Error(`Saved but not published (${result.reason})`);
      }
      created++;
      if (!result.indexed) unlisted = true;
      if (item.slug && result.post.slug !== item.slug) {
        note(
          `Its address is now ${result.post.slug}: another one already uses ${item.slug}`
        );
      }
    };

    try {
      const existing = await getPost(id);
      if (existing) {
        // A run that stopped half way left it unpublished.
        const { publishedAt, trashedAt } = existing.post;
        if (publishedAt || trashedAt) skipped++;
        else await publish(existing.etag);
        continue;
      }

      const parsed = parsePostContent(await contentOf(item, addImage, note));
      if (!parsed.ok) throw new Error(parsed.error);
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

const reports = () =>
  getStore({ name: 'site-content-settings', consistency: 'strong' });

/** Kept so the setup page can show it after the redirect. */
export async function saveImportReport(result: ImportResult): Promise<void> {
  await reports().setJSON(REPORT, { ...result, at: new Date().toISOString() });
}

export async function readImportReport(): Promise<ImportReport | null> {
  try {
    return await reports().get(REPORT, { type: 'json' });
  } catch (error) {
    console.error('[import] Could not read the last report:', error);
    return null;
  }
}
