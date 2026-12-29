/** How a news post's blocks sit on the page (plan 262). */
import type { Block } from './types';

export interface Band {
  /** Full width, rather than beside the side column. */
  wide: boolean;
  blocks: Block[];
  /** What can be acted on, held in the side column beside this band's text. */
  held?: Block;
}

function isWide(block: Block): boolean {
  switch (block.type) {
    case 'photo':
    case 'products':
    case 'event':
      return true;
    case 'embed':
      // Instagram and TikTok are upright, and huge at full width.
      return (
        block.attrs.provider === 'youtube' || block.attrs.provider === 'vimeo'
      );
    case 'video':
      return block.attrs.width > block.attrs.height;
    default:
      return false;
  }
}

/** An event, or a Product on its own: something to act on. */
const canHold = (block: Block): boolean =>
  block.type === 'event' ||
  (block.type === 'products' && block.attrs.items.length === 1);

/** Two photos that follow each other share a row. */
const pairs = (band: Band, block: Block): boolean =>
  block.type === 'photo' &&
  band.blocks.length === 1 &&
  band.blocks[0].type === 'photo';

function banded(blocks: Block[]): Band[] {
  const bands: Band[] = [];
  for (const block of blocks) {
    const wide = isWide(block);
    const last = bands.at(-1);
    if (last && (wide ? pairs(last, block) : !last.wide)) {
      last.blocks.push(block);
    } else bands.push({ wide, blocks: [block] });
  }
  return bands;
}

/**
 * Running text shares a band; each wide block has its own. A post with one thing
 * to act on holds it beside its first text, wherever it was written; with more
 * than one, all stay where they were.
 */
export function bandsOf(blocks: Block[]): Band[] {
  const holdable = blocks.filter(canHold);
  if (holdable.length === 1) {
    const [held] = holdable;
    const rest = banded(blocks.filter((block) => block !== held));
    const text = rest.find((band) => !band.wide);
    if (text) {
      text.held = held;
      return rest;
    }
  }
  return banded(blocks);
}
