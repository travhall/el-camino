import { describe, it, expect } from 'vitest';
import { bandsOf } from '../bands';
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

const photo = {
  type: 'photo',
  attrs: { mediaId: 'm', width: 4, height: 3, alt: '', caption: '' },
} as Block;
const event = { type: 'event', attrs: { name: 'Jam' } } as Block;
const one: Block = {
  type: 'products',
  attrs: { items: [{ id: 'A', name: 'A' }] },
};
const two: Block = {
  type: 'products',
  attrs: {
    items: [
      { id: 'A', name: 'A' },
      { id: 'B', name: 'B' },
    ],
  },
};

describe('bandsOf photos', () => {
  it('runs a photo full width', () => {
    expect(shape([text('a'), photo, text('b')])).toEqual([
      [false, ['paragraph']],
      [true, ['photo']],
      [false, ['paragraph']],
    ]);
  });

  it('pairs photos that follow each other, two to a row', () => {
    expect(shape([photo, photo, photo])).toEqual([
      [true, ['photo', 'photo']],
      [true, ['photo']],
    ]);
  });
});

describe('bandsOf held block', () => {
  const held = (blocks: Block[]) => bandsOf(blocks).map((band) => band.held);

  it('holds a lone Product beside the first text', () => {
    const blocks = [two, text('a'), one, text('b')];

    expect(held(blocks)).toEqual([undefined, one]);
    // The text either side of it is one run again.
    expect(shape(blocks)).toEqual([
      [true, ['products']],
      [false, ['paragraph', 'paragraph']],
    ]);
  });

  // One event is in the header by now; any still here are one of several.
  it('never holds an event', () => {
    expect(held([text('a'), event])).toEqual([undefined, undefined]);
  });

  it('leaves several lone Products where they were written', () => {
    const blocks = [text('a'), one, one];

    expect(held(blocks)).toEqual([undefined, undefined, undefined]);
  });

  it('leaves it where it is when there is no text to sit beside', () => {
    expect(shape([one])).toEqual([[true, ['products']]]);
    expect(held([one])).toEqual([undefined]);
  });
});
