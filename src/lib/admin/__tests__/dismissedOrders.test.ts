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

vi.mock('@netlify/blobs', () => ({
  getStore: vi.fn(() => mockStore),
}));

import { getStore } from '@netlify/blobs';
import {
  dismissOrder,
  undismissOrder,
  filterDismissed,
  listDismissed,
  countDismissed,
} from '../dismissedOrders';

const order = (orderId: string) => ({ orderId, name: `Customer ${orderId}` });

beforeEach(() => {
  records.clear();
  vi.clearAllMocks();
  vi.mocked(getStore).mockReturnValue(
    mockStore as unknown as ReturnType<typeof getStore>
  );
});

describe('dismissOrder + filterDismissed', () => {
  it('hides a dismissed order and leaves the others', async () => {
    await dismissOrder('A');
    const shown = await filterDismissed([order('A'), order('B'), order('C')]);
    expect(shown.map((o) => o.orderId)).toEqual(['B', 'C']);
  });

  it('returns the same objects it was given (not copies of the ids)', async () => {
    const orders = [order('A'), order('B')];
    const shown = await filterDismissed(orders);
    expect(shown[0]).toBe(orders[0]);
  });

  it('dismissing twice stores the order once', async () => {
    await dismissOrder('A');
    await dismissOrder('A');
    expect(records.size).toBe(1);
    expect(await countDismissed()).toBe(1);
  });

  it('two quick dismissals both survive (one record per order, no shared array)', async () => {
    await Promise.all([dismissOrder('A'), dismissOrder('B')]);
    const shown = await filterDismissed([order('A'), order('B'), order('C')]);
    expect(shown.map((o) => o.orderId)).toEqual(['C']);
  });

  it('does not touch the store when there is nothing to filter', async () => {
    expect(await filterDismissed([])).toEqual([]);
    expect(mockStore.list).not.toHaveBeenCalled();
  });

  it('fails open: if the store is unavailable every order is still shown', async () => {
    vi.mocked(getStore).mockImplementation(() => {
      throw new Error('MissingBlobsEnvironmentError');
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const orders = [order('A'), order('B')];
    expect(await filterDismissed(orders)).toEqual(orders);
  });
});

describe('dismissOrder errors', () => {
  it('rejects, rather than pretending to have hidden the order, when the write fails', async () => {
    mockStore.setJSON.mockRejectedValueOnce(new Error('blobs down'));
    await expect(dismissOrder('A')).rejects.toThrow('blobs down');
  });

  it('rejects an empty order id', async () => {
    await expect(dismissOrder('')).rejects.toThrow(/orderId/);
    expect(mockStore.setJSON).not.toHaveBeenCalled();
  });
});

describe('undismissOrder', () => {
  it('makes a dismissed order reappear', async () => {
    await dismissOrder('A');
    expect(await filterDismissed([order('A')])).toEqual([]);

    await undismissOrder('A');
    expect(await filterDismissed([order('A')])).toEqual([order('A')]);
    expect(await countDismissed()).toBe(0);
  });

  it('is harmless for an order that was never dismissed', async () => {
    await expect(undismissOrder('nope')).resolves.toBeUndefined();
  });
});

describe('listDismissed', () => {
  it('returns each hidden order with what was recorded about it, newest first', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-01T10:00:00Z'));
    await dismissOrder('A', { customerName: 'Ada Shipper', from: 'shipping' });
    vi.setSystemTime(new Date('2026-11-02T10:00:00Z'));
    await dismissOrder('B', { customerName: 'Pat Pickup', from: 'pickups' });
    vi.useRealTimers();

    const list = await listDismissed();
    expect(list.map((d) => d.orderId)).toEqual(['B', 'A']);
    expect(list[0]).toMatchObject({
      orderId: 'B',
      customerName: 'Pat Pickup',
      from: 'pickups',
      dismissedAt: '2026-11-02T10:00:00.000Z',
    });
  });

  it('works for an order dismissed with no details', async () => {
    await dismissOrder('A');
    const [only] = await listDismissed();
    expect(only).toMatchObject({ orderId: 'A' });
    expect(only!.customerName).toBeUndefined();
  });

  it('caps how many records it reads', async () => {
    for (const id of ['A', 'B', 'C']) await dismissOrder(id);
    mockStore.get.mockClear();
    const list = await listDismissed({ limit: 2 });
    expect(list).toHaveLength(2);
    expect(mockStore.get).toHaveBeenCalledTimes(2);
  });

  it('trims a very long customer name rather than storing it whole', async () => {
    await dismissOrder('A', { customerName: 'x'.repeat(500) });
    const [only] = await listDismissed();
    expect(only!.customerName!.length).toBeLessThanOrEqual(100);
  });
});

describe('countDismissed', () => {
  it('counts keys without reading any record', async () => {
    await dismissOrder('A');
    await dismissOrder('B');
    mockStore.get.mockClear();
    expect(await countDismissed()).toBe(2);
    expect(mockStore.get).not.toHaveBeenCalled();
  });
});
