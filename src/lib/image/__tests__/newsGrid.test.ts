import { describe, expect, it } from 'vitest';
import { newsGridSources } from '../newsGrid';

const PHOTO = '/media/9948030aa0ea7f290adc1ebbaf85504e';
const params = (entry: string) =>
  new URL(entry.split(' ')[0], 'https://example.com').searchParams;

describe('newsGridSources', () => {
  const sources = newsGridSources(PHOTO);

  it.each(['avif', 'webp', 'jpeg'] as const)(
    'offers a square %s for normal and for retina screens',
    (format) => {
      const entries = sources[format]!.split(', ');
      expect(entries.map((e) => e.split(' ')[1])).toEqual(['320w', '640w']);
      expect(entries.map((e) => params(e).get('w'))).toEqual(['320', '640']);
      expect(entries.map((e) => params(e).get('h'))).toEqual(['320', '640']);
    }
  );

  it('compresses the retina photo harder, so it weighs no more', () => {
    expect(sources.avif!.split(', ').map((e) => params(e).get('q'))).toEqual([
      '85',
      '50',
    ]);
  });

  it('resizes a Square product photo used on a post', () => {
    const product = newsGridSources(
      'https://items-images-production.s3.us-west-2.amazonaws.com/files/abc/original.jpeg'
    );
    expect(product.avif).toBeUndefined();
    expect(product.jpeg.split(', ').map((e) => params(e).get('w'))).toEqual([
      '320',
      '640',
    ]);
    expect(product.src).toContain('/.netlify/images?');
  });

  it('never writes "undefined" for a picture it cannot resize', () => {
    const video = newsGridSources(
      'https://i.ytimg.com/vi/abc123/hqdefault.jpg'
    );
    expect(video.avif).toBeUndefined();
    expect(video.webp).toBeUndefined();
    expect(video.jpeg).not.toContain('undefined');
    expect(video.src).toBe('https://i.ytimg.com/vi/abc123/hqdefault.jpg');
  });

  it('falls back to the smaller photo', () => {
    expect(params(sources.src).get('w')).toBe('320');
  });
});
