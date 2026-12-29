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

  it('holds the only event beside the first text', () => {
    const blocks = [two, text('a'), event, text('b')];

    expect(held(blocks)).toEqual([undefined, event]);
    // The text either side of it is one run again.
    expect(shape(blocks)).toEqual([
      [true, ['products']],
      [false, ['paragraph', 'paragraph']],
    ]);
  });

  it('holds a lone Product the same way', () => {
    expect(held([text('a'), one])).toEqual([one]);
  });

  it('leaves several where they were written', () => {
    const blocks = [text('a'), one, event];

    expect(held(blocks)).toEqual([undefined, undefined, undefined]);
    expect(bandsOf(blocks)).toHaveLength(3);
  });

  it('leaves it where it is when there is no text to sit beside', () => {
    expect(shape([event])).toEqual([[true, ['event']]]);
    expect(held([event])).toEqual([undefined]);
  });
});
