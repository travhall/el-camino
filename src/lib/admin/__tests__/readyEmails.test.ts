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
  getReadyEmail,
  readyEmails,
  recordReadyEmail,
} from '../readyEmails';

beforeEach(() => {
  records.clear();
  vi.clearAllMocks();
});

const READY = '2026-12-26T21:05:00.000Z';
const LATER = '2026-12-27T15:00:00.000Z';
const LAST = '2026-12-28T16:00:00.000Z';

describe('ready emails', () => {
  it('remembers when each order was told it is ready', async () => {
    await recordReadyEmail('A', READY);

    const told = await readyEmails(['A', 'B']);

    expect([...told]).toEqual([['A', { orderId: 'A', sentAt: READY }]]);
    expect(mockStore.get).toHaveBeenCalledTimes(1); // nothing read for B
  });

  it('keeps when it was ready beside the latest reminder', async () => {
    await recordReadyEmail('A', READY);
    await recordReadyEmail('A', LATER, 'reminder');
    await recordReadyEmail('A', LAST, 'reminder');

    expect(await getReadyEmail('A')).toEqual({
      orderId: 'A',
      sentAt: READY,
      remindedAt: LAST,
    });
  });

  // The ready mark can be missing if its save failed
  it('marks a reminder for an order with no ready mark', async () => {
    await recordReadyEmail('A', LATER, 'reminder');

    expect(await getReadyEmail('A')).toEqual({
      orderId: 'A',
      sentAt: LATER,
      remindedAt: LATER,
    });
  });

  it('forgets an order', async () => {
    await recordReadyEmail('A', READY);
    await clearReadyEmail('A');

    expect(await getReadyEmail('A')).toBeNull();
    expect((await readyEmails(['A'])).size).toBe(0);
  });

  // The list matters more than the mark on it
  it('marks nothing when the store cannot be read', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    mockStore.list.mockRejectedValueOnce(new Error('down'));

    expect((await readyEmails(['A'])).size).toBe(0);
    error.mockRestore();
  });

  it('asks the store nothing for an empty list', async () => {
    await readyEmails([]);
    expect(mockStore.list).not.toHaveBeenCalled();
  });
});
