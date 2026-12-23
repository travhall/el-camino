import { describe, it, expect } from 'vitest';
import { bandsOf, isShort } from '../bands';
import type { Block } from '../types';

const text = (words: string): Block => ({
  type: 'paragraph',
  content: [{ type: 'text', text: words }],
});
const products: Block = {
  type: 'products',
  attrs: { items: [{ id: 'A', name: 'A very long Product name' }] },
};
const embed = (provider: 'youtube' | 'vimeo' | 'instagram' | 'tiktok') =>
  ({ type: 'embed', attrs: { provider, id: '1' } }) as Block;
const clip = (width: number, height: number): Block => ({
  type: 'video',
  attrs: { publicId: 'c', width, height },
});

const shape = (blocks: Block[]) =>
  bandsOf(blocks).map((band) => [
    band.wide,
    band.blocks.map((block) => block.type),
  ]);

describe('bandsOf', () => {
  it('keeps running text together and gives Products their own band', () => {
    expect(
      shape([text('a'), text('b'), products, text('c'), products, products])
    ).toEqual([
      [false, ['paragraph', 'paragraph']],
      [true, ['products']],
      [false, ['paragraph']],
      [true, ['products']],
      [true, ['products']],
    ]);
  });

  it('widens YouTube, Vimeo and landscape clips only', () => {
    const widths = [
      embed('youtube'),
      embed('vimeo'),
      embed('instagram'),
      embed('tiktok'),
      clip(1920, 1080),
      clip(1080, 1920),
    ].map((block) => bandsOf([block])[0].wide);
    expect(widths).toEqual([true, true, false, false, true, false]);
  });

  it('is nothing for an empty post', () => {
    expect(bandsOf([])).toEqual([]);
  });
});

describe('isShort', () => {
  it('counts the running text, not the Product names', () => {
    expect(isShort([text('Come by.'), ...Array(12).fill(products)])).toBe(true);
    expect(isShort([text('x'.repeat(200))])).toBe(false);
  });
});
