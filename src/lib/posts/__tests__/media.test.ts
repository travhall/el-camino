// @vitest-environment node
import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { APIContext } from 'astro';

const fake = vi.hoisted(() => {
  const data = new Map<string, ArrayBuffer>();
  const state = { down: false };
  const check = () => {
    if (state.down) throw new Error('Blobs is down');
  };
  const getStore = vi.fn(() => ({
    set: async (key: string, value: ArrayBuffer) => {
      check();
      data.set(key, value);
      return { modified: true, etag: '"1"' };
    },
    get: async (key: string) => {
      check();
      return data.get(key) ?? null;
    },
  }));
  return { data, state, getStore };
});

vi.mock('@netlify/blobs', () => ({ getStore: fake.getStore }));

import { readImage, saveImage, sniffImageType } from '../media';
import { GET } from '@/pages/media/[id]';

const bytes = (...values: (number | string)[]) =>
  new Uint8Array(
    values.flatMap((value) =>
      typeof value === 'number'
        ? [value]
        : [...value].map((char) => char.charCodeAt(0))
    )
  );

const JPEG = bytes(0xff, 0xd8, 0xff, 0xe0, 1, 2, 3);
const PNG = bytes(0x89, 'PNG', 0x0d, 0x0a, 0x1a, 0x0a, 1);
const WEBP = bytes('RIFF', 1, 0, 0, 0, 'WEBPVP8 ');

beforeEach(() => {
  fake.data.clear();
  fake.state.down = false;
  vi.clearAllMocks();
});

describe('sniffImageType', () => {
  it.each([
    ['image/jpeg', JPEG],
    ['image/png', PNG],
    ['image/webp', WEBP],
  ])('knows %s by its first bytes', (type, image) => {
    expect(sniffImageType(image)).toBe(type);
  });

  it.each([
    ['SVG', bytes('<svg xmlns="http://www.w3.org/2000/svg"></svg>')],
    ['SVG with a prolog', bytes('<?xml version="1.0"?><svg></svg>')],
    ['text', bytes('just some words')],
    ['a GIF', bytes('GIF89a', 1, 2, 3)],
    ['a RIFF that is not WebP', bytes('RIFF', 1, 0, 0, 0, 'WAVEfmt ')],
    ['a cut-off PNG', bytes(0x89, 'PNG')],
    ['nothing', bytes()],
  ])('rejects %s', (_what, image) => {
    expect(sniffImageType(image)).toBeNull();
  });
});

describe('saveImage', () => {
  it('names an image by the first 32 hex of its sha256', async () => {
    const id = await saveImage(JPEG);

    expect(id).toMatch(/^[a-f0-9]{32}$/);
    expect(await saveImage(JPEG.slice())).toBe(id);
    expect(await saveImage(PNG)).not.toBe(id);
    expect(fake.data.size).toBe(2);
    expect(fake.getStore).toHaveBeenCalledWith({
      name: 'media',
      consistency: 'strong',
    });
  });

  it('stores only the bytes given, not the buffer they sit in', async () => {
    const padded = new Uint8Array([9, 9, ...JPEG, 9]);
    const id = await saveImage(padded.subarray(2, 2 + JPEG.length));

    expect(new Uint8Array(fake.data.get(id)!)).toEqual(JPEG);
    expect(id).toBe(await saveImage(JPEG));
  });

  it('refuses what is not a JPEG, PNG or WebP, and stores nothing', async () => {
    await expect(saveImage(bytes('<svg></svg>'))).rejects.toThrow();
    expect(fake.data.size).toBe(0);
  });

  it('reports a failed write', async () => {
    fake.state.down = true;

    await expect(saveImage(JPEG)).rejects.toThrow();
  });
});

describe('readImage', () => {
  it('gives the bytes back with their type', async () => {
    const id = await saveImage(WEBP);

    const image = await readImage(id);

    expect(image?.type).toBe('image/webp');
    expect(new Uint8Array(image!.bytes)).toEqual(WEBP);
  });

  it('is null for an image that was never saved', async () => {
    expect(await readImage('0'.repeat(32))).toBeNull();
  });

  it.each(['', 'abc', 'A'.repeat(32), `${'a'.repeat(32)}/x`, '../post/1'])(
    'does not look up %j',
    async (id) => {
      expect(await readImage(id)).toBeNull();
      expect(fake.getStore).not.toHaveBeenCalled();
    }
  );
});

describe('GET /media/[id]', () => {
  const get = (id?: string) => GET({ params: { id } } as unknown as APIContext);

  it('serves an image to be cached for good and never sniffed', async () => {
    const id = await saveImage(PNG);

    const response = await get(id);

    expect(response.status).toBe(200);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(PNG);
    expect(Object.fromEntries(response.headers)).toEqual({
      'content-type': 'image/png',
      'cache-control': 'public, max-age=31536000, immutable',
      'netlify-cdn-cache-control': 'public, s-maxage=31536000, durable',
      'x-content-type-options': 'nosniff',
    });
  });

  it.each([undefined, 'nope', '0'.repeat(32)])(
    'answers 404 for %j',
    async (id) => {
      expect((await get(id)).status).toBe(404);
    }
  );

  it('answers 503, uncached, when the store cannot be read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    fake.state.down = true;

    const response = await get('0'.repeat(32));

    expect(response.status).toBe(503);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
  });
});
