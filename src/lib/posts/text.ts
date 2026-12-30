/** Plain-text views of a post document: search, summaries, product lookups. */
import type { Block, Inline, PostContent, PostDoc } from './types';

const SUMMARY_MAX = 160;

/** Every block in reading order, including those inside lists and quotes. */
export function* walk(blocks: Block[]): Generator<Block> {
  for (const block of blocks) {
    yield block;
    if (block.type === 'blockquote') yield* walk(block.content);
    if (block.type === 'bulletList' || block.type === 'orderedList') {
      for (const item of block.content) yield* walk(item.content);
    }
  }
}

const collapse = (text: string) => text.replace(/\s+/g, ' ').trim();

// Runs are joined with no gap: a mark can split a word.
const inlineText = (content: Inline[] = []) =>
  content.map((node) => (node.type === 'text' ? node.text : ' ')).join('');

function blockText(block: Block): string {
  switch (block.type) {
    case 'paragraph':
    case 'heading':
      return inlineText(block.content);
    case 'photo':
      return block.attrs.caption;
    case 'products':
      return block.attrs.items.map((item) => item.name).join(' ');
    case 'event':
      return `${block.attrs.name} ${block.attrs.description}`;
    case 'blockquote':
      return block.attrs?.cite ?? '';
    default:
      return '';
  }
}

/** The words of each block that has any, in reading order. */
export const docLines = (doc: PostDoc): string[] =>
  Array.from(walk(doc.content), blockText).filter(Boolean);

export function docText(doc: PostDoc): string {
  return collapse(docLines(doc).join(' '));
}

function cut(text: string): string {
  if (text.length <= SUMMARY_MAX) return text;
  // One past the limit, so a word ending exactly at it is kept.
  const space = text.lastIndexOf(' ', SUMMARY_MAX);
  if (space > 0) return text.slice(0, space);
  // One very long word: cut it, but never through a surrogate pair.
  return text.slice(0, SUMMARY_MAX).replace(/[\uD800-\uDBFF]$/, '');
}

/** The written summary, else the first paragraph cut to 160 characters. */
export function summaryOf(content: PostContent): string {
  const written = content.summary.trim();
  if (written) return written;
  for (const block of walk(content.doc.content)) {
    if (block.type !== 'paragraph') continue;
    const text = collapse(blockText(block));
    if (text) return cut(text);
  }
  return '';
}

export function productIds(doc: PostDoc): string[] {
  const ids = new Set<string>();
  for (const block of walk(doc.content)) {
    if (block.type !== 'products') continue;
    for (const item of block.attrs.items) ids.add(item.id);
  }
  return [...ids];
}
