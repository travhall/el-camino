/**
 * The trust boundary for post content: everything saved or rendered passes
 * through here. The result is built field by field from the input, so an
 * attribute that is not named below never reaches the store or a page.
 */
import { isEmbed } from './embeds';
import { isDate, isTime } from './eventDate';
import {
  type Block,
  type Cover,
  type EventAttrs,
  type Inline,
  type ListItem,
  type Mark,
  type PostContent,
  type Tag,
  PRODUCT_STYLES,
} from './types';

const MAX_TITLE = 300;
const MAX_SUMMARY = 1000;
const MAX_TAGS = 50;
const MAX_BLOCKS = 2000;
const MAX_INLINE = 20_000;
const MAX_TEXT = 200_000; // characters across every text node
const MAX_DEPTH = 20; // a list level uses two (list, listItem)
/** The name under a quote. */
export const CITE_MAX = 80;
const MAX_HREF = 2048;
const MAX_CAPTION = 1000; // also alt text and product names
const MAX_PRODUCTS = 50;
const MAX_PIXELS = 100_000;
/** How long an event's words may be: the form says so before the store does. */
export const EVENT_LIMITS = { name: 200, location: 200, description: 1000 };

const MEDIA_ID = /^[a-f0-9]{32}$/;
const PUBLIC_ID = /^[\w\-/]{1,200}$/; // no dot, so never `..`
const PRODUCT_ID = /^[\w-]{1,192}$/;
// Letters, numbers and `%`, which tags that came from WordPress can hold;
// nothing that could change the path of `/news/tag/<slug>`.
const TAG_SLUG = /^[\p{L}\p{M}\p{N}_%-]{1,200}$/u;
// Any slug, not only one in use: the list can change while a post is open.
const SECTION_SLUG = /^[a-z0-9-]{1,100}$/;
// `/` must not be followed by `/` or `\`: browsers read both as another host.
const HREF = /^(?:https?:\/\/|mailto:|\/(?![/\\]))/i;
// Browsers delete tabs and newlines inside a URL, so `/<tab>/host` is `//host`.
const CONTROL = /\p{Cc}/u;

/** Whether a link may be stored. */
export const isHref = (href: string): boolean =>
  href.length <= MAX_HREF && !CONTROL.test(href) && HREF.test(href);

/** What was typed as a link: a web address or an email, scheme or not. */
export function asHref(typed: string): string | null {
  const text = typed.trim();
  if (isHref(text)) return text;
  // Nothing with a scheme of its own is dressed up as another.
  if (/\s|^[a-z][a-z\d+-]*:/i.test(text)) return null;
  if (/^[^@/]+@[^@/]+\.[^@/]+$/.test(text)) return `mailto:${text}`;
  return /^[^/.]+(\.[^/.]+)+(\/|$)/.test(text) ? `https://${text}` : null;
}

export const isTagSlug = (slug: string): boolean => TAG_SLUG.test(slug);

class Invalid extends Error {}

function fail(what: string): never {
  throw new Invalid(`Invalid ${what}`);
}

interface Budget {
  blocks: number;
  inline: number;
  text: number;
}

function record(value: unknown, what: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    fail(what);
  }
  return value as Record<string, unknown>;
}

function list<T>(
  value: unknown,
  what: string,
  parse: (item: unknown) => T,
  max = Infinity
): T[] {
  if (!Array.isArray(value) || value.length > max) fail(what);
  return Array.from(value, parse);
}

function str(value: unknown, what: string, max: number): string {
  if (typeof value !== 'string' || value.length > max) fail(what);
  return value;
}

function match(value: unknown, pattern: RegExp, what: string): string {
  if (typeof value !== 'string' || !pattern.test(value)) fail(what);
  return value;
}

function bool(value: unknown, what: string): boolean {
  if (typeof value !== 'boolean') fail(what);
  return value;
}

function oneOf<const T>(
  value: unknown,
  allowed: readonly T[],
  what: string
): T {
  if (!allowed.includes(value as T)) fail(what);
  return value as T;
}

function pixels(value: unknown): number {
  if (!Number.isInteger(value)) fail('size');
  const n = value as number;
  if (n < 1 || n > MAX_PIXELS) fail('size');
  return n;
}

function sized(a: Record<string, unknown>) {
  return { width: pixels(a.width), height: pixels(a.height) };
}

function parseMark(input: unknown): Mark {
  const mark = record(input, 'mark');
  const type = oneOf(mark.type, ['bold', 'italic', 'link'], 'mark');
  if (type !== 'link') return { type };
  const href = str(record(mark.attrs, 'link').href, 'link', MAX_HREF);
  if (!isHref(href)) fail('link');
  return { type, attrs: { href } };
}

/** Empty text nodes are dropped: the editor refuses to load them. */
function parseInline(input: unknown, budget: Budget): Inline[] {
  if (++budget.inline > MAX_INLINE) fail('document: too long');
  const node = record(input, 'text');
  const type = oneOf(node.type, ['text', 'hardBreak'], 'text');
  if (type === 'hardBreak') return [{ type }];

  if (typeof node.text !== 'string') fail('text');
  budget.text += node.text.length;
  if (budget.text > MAX_TEXT) fail('document: too long');
  const marks =
    node.marks === undefined ? [] : list(node.marks, 'mark', parseMark, 3);
  if (!node.text) return [];
  const unique = marks.filter(
    (mark, i) => marks.findIndex((m) => m.type === mark.type) === i
  );
  return [{ type, text: node.text, ...(unique.length && { marks: unique }) }];
}

function parseListItem(
  input: unknown,
  budget: Budget,
  depth: number
): ListItem {
  if (++budget.blocks > MAX_BLOCKS) fail('document: too many blocks');
  const item = record(input, 'list item');
  const type = oneOf(item.type, ['listItem'], 'list item');
  return { type, content: parseBlocks(item.content, budget, depth + 1) };
}

function parseBlocks(input: unknown, budget: Budget, depth: number): Block[] {
  if (depth > MAX_DEPTH) fail('document: nested too deeply');
  return list(input, 'content', (item) => parseBlock(item, budget, depth));
}

function parseEvent(a: Record<string, unknown>): EventAttrs {
  const name = str(a.name, 'event name', EVENT_LIMITS.name);
  if (!name.trim()) fail('event name');
  const date = str(a.date, 'event date', 10);
  if (!isDate(date)) fail('event date');
  const time = (value: unknown) => {
    const text = str(value, 'event time', 5);
    if (text && !isTime(text)) fail('event time');
    return text;
  };
  const start = time(a.start);
  const end = time(a.end);
  if (end && !start) fail('event time: an end without a start');
  const url = str(a.url, 'sign-up link', MAX_HREF);
  if (url && !isHref(url)) fail('sign-up link');
  return {
    name,
    date,
    start,
    end,
    location: str(a.location, 'event location', EVENT_LIMITS.location),
    description: str(
      a.description,
      'event description',
      EVENT_LIMITS.description
    ),
    url,
    registrationRequired: bool(a.registrationRequired, 'registration setting'),
    photo: parseCover(a.photo),
  };
}

function parseBlock(input: unknown, budget: Budget, depth: number): Block {
  if (++budget.blocks > MAX_BLOCKS) fail('document: too many blocks');
  const node = record(input, 'block');
  const attrs = () => record(node.attrs, 'block settings');
  const inline = () => {
    if (node.content === undefined) return {};
    const content = list(node.content, 'content', (item) =>
      parseInline(item, budget)
    ).flat();
    return content.length ? { content } : {};
  };

  switch (node.type) {
    case 'paragraph':
      return { type: node.type, ...inline() };
    case 'heading': {
      const level = oneOf(attrs().level, [2, 3], 'heading level');
      return { type: node.type, attrs: { level }, ...inline() };
    }
    case 'bulletList':
    case 'orderedList':
      return {
        type: node.type,
        content: list(node.content, 'list', (item) =>
          parseListItem(item, budget, depth + 1)
        ),
      };
    case 'blockquote': {
      const said = node.attrs === undefined ? undefined : attrs().cite;
      const cite =
        said === undefined ? '' : str(said, 'quote name', CITE_MAX).trim();
      return {
        type: node.type,
        ...(cite && { attrs: { cite } }),
        content: parseBlocks(node.content, budget, depth + 1),
      };
    }
    case 'horizontalRule':
      return { type: node.type };
    case 'photo': {
      const a = attrs();
      return {
        type: node.type,
        attrs: {
          mediaId: match(a.mediaId, MEDIA_ID, 'photo'),
          ...sized(a),
          alt: str(a.alt, 'alt text', MAX_CAPTION),
          caption: str(a.caption, 'caption', MAX_CAPTION),
        },
      };
    }
    case 'embed': {
      const a = attrs();
      const embed = {
        provider: oneOf(
          a.provider,
          ['youtube', 'vimeo', 'instagram', 'tiktok'],
          'video provider'
        ),
        id: str(a.id, 'video link', Infinity),
        // The editor writes null for an attribute that is not set.
        ...(a.hash != null && { hash: str(a.hash, 'video link', Infinity) }),
      };
      if (!isEmbed(embed)) fail('video link');
      return { type: node.type, attrs: embed };
    }
    case 'video': {
      const a = attrs();
      return {
        type: node.type,
        attrs: {
          publicId: match(a.publicId, PUBLIC_ID, 'video'),
          ...sized(a),
        },
      };
    }
    case 'products': {
      const items = list(
        attrs().items,
        'products',
        (input) => {
          const item = record(input, 'product');
          return {
            id: match(item.id, PRODUCT_ID, 'product'),
            name: str(item.name, 'product name', MAX_CAPTION),
          };
        },
        MAX_PRODUCTS
      );
      // The editor writes null for a grid.
      const { style } = attrs();
      return {
        type: node.type,
        attrs: {
          items,
          ...(style != null && {
            style: oneOf(style, PRODUCT_STYLES, 'product layout'),
          }),
        },
      };
    }
    case 'event':
      return { type: node.type, attrs: parseEvent(attrs()) };
    default:
      return fail('block');
  }
}

function parseTag(input: unknown): Tag {
  const tag = record(input, 'tag');
  const name = str(tag.name, 'tag', 100);
  if (!name) fail('tag');
  return { name, slug: match(tag.slug, TAG_SLUG, 'tag') };
}

function parseCover(input: unknown): Cover | null {
  if (input === null) return null;
  const cover = record(input, 'cover');
  return {
    mediaId: match(cover.mediaId, MEDIA_ID, 'cover'),
    ...sized(cover),
  };
}

export function parsePostContent(
  input: unknown
): { ok: true; content: PostContent } | { ok: false; error: string } {
  try {
    const post = record(input, 'post');
    const doc = record(post.doc, 'document');
    const budget: Budget = { blocks: 0, inline: 0, text: 0 };
    return {
      ok: true,
      content: {
        title: str(post.title, 'title', MAX_TITLE),
        doc: {
          type: oneOf(doc.type, ['doc'], 'document'),
          content: parseBlocks(doc.content, budget, 1),
        },
        section: match(post.section, SECTION_SLUG, 'section'),
        event: bool(post.event, 'event'),
        featured: bool(post.featured, 'featured'),
        tags: list(post.tags, 'tags', parseTag, MAX_TAGS),
        summary: str(post.summary, 'summary', MAX_SUMMARY),
        cover: parseCover(post.cover),
      },
    };
  } catch (error) {
    if (error instanceof Invalid) return { ok: false, error: error.message };
    throw error;
  }
}
