/** How a news post's blocks sit on the page (plan 262). */
import { docText } from './text';
import type { Block } from './types';

export interface Band {
  /** Full width, rather than in the reading column. */
  wide: boolean;
  blocks: Block[];
}

function isWide(block: Block): boolean {
  switch (block.type) {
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

/** Running text shares a band; each wide block has its own. */
export function bandsOf(blocks: Block[]): Band[] {
  const bands: Band[] = [];
  for (const block of blocks) {
    const wide = isWide(block);
    const last = bands.at(-1);
    if (!wide && last && !last.wide) last.blocks.push(block);
    else bands.push({ wide, blocks: [block] });
  }
  return bands;
}

/** A few lines only: the page sets them larger and centred. */
export const isShort = (blocks: Block[]): boolean =>
  docText({ type: 'doc', content: blocks.filter((block) => !isWide(block)) })
    .length < 200;
