import { describe, it, expect, beforeEach, vi } from 'vitest';

// An in-memory stand-in for the Netlify Blobs store, one record per key.
const records = new Map<string, unknown>();
const mockStore = {
  setJSON: vi.fn(async (key: string, value: unknown) => {
    records.set(key, value);
  }),
  get: vi.fn(async (key: string) => records.get(key) ?? null),
  list: vi.fn(async () => ({
    blobs: [...records.keys()].map((key) => ({ key })),
  })),
  delete: vi.fn(async (key: string) => {
    records.delete(key);
  }),
};

vi.mock('@netlify/blobs', () => ({ getStore: vi.fn(() => mockStore) }));

import {
  clearReadyEmail,
  readyEmailTimes,
  recordReadyEmail,
} from '../readyEmails';

beforeEach(() => {
  records.clear();
  vi.clearAllMocks();
});

describe('ready emails', () => {
  it('remembers when each order was told it is ready', async () => {
    await recordReadyEmail('A', '2026-12-26T21:05:00.000Z');

    const times = await readyEmailTimes(['A', 'B']);

    expect([...times]).toEqual([['A', '2026-12-26T21:05:00.000Z']]);
    expect(mockStore.get).toHaveBeenCalledTimes(1); // nothing read for B
  });

  it('keeps the latest send', async () => {
    await recordReadyEmail('A', '2026-12-26T21:05:00.000Z');
    await recordReadyEmail('A', '2026-12-27T15:00:00.000Z');

    expect((await readyEmailTimes(['A'])).get('A')).toBe(
      '2026-12-27T15:00:00.000Z'
    );
  });

  it('forgets an order', async () => {
    await recordReadyEmail('A', '2026-12-26T21:05:00.000Z');
    await clearReadyEmail('A');

    expect((await readyEmailTimes(['A'])).size).toBe(0);
  });

  // The list matters more than the mark on it
  it('marks nothing when the store cannot be read', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    mockStore.list.mockRejectedValueOnce(new Error('down'));

    expect((await readyEmailTimes(['A'])).size).toBe(0);
    error.mockRestore();
  });

  it('asks the store nothing for an empty list', async () => {
    await readyEmailTimes([]);
    expect(mockStore.list).not.toHaveBeenCalled();
  });
});
