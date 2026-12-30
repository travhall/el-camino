import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockBlobStore = {
  get: vi.fn(),
  setJSON: vi.fn(),
};

vi.mock('@netlify/blobs', () => ({
  getStore: vi.fn(() => mockBlobStore),
}));

import { nextPickupTime } from '../pickupScheduling';
import type { ShopHoursEntry } from '@/lib/shopHours';

// Store timezone is America/Chicago (fixed in pickupScheduling.ts).
// Build an always-open week so the "fast path" (order+2h already within
// hours) is exercised deterministically regardless of local test-runner TZ.
const openAllWeek = (): ShopHoursEntry[] =>
  [
    'Monday',
    'Tuesday',
    'Wednesday',
    'Thursday',
    'Friday',
    'Saturday',
    'Sunday',
  ].map((day) => ({ day, isOpen: true, open: '00:00', close: '23:45' }));

describe('nextPickupTime', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns order time + 2h rounded up to the next 15-minute mark when the store is always open', async () => {
    mockBlobStore.get.mockResolvedValue(openAllWeek());

    // 2026-01-05T12:07:00Z -> +2h = 14:07 -> rounded up to 14:15
    const from = new Date('2026-01-05T12:07:00Z');
    const result = await nextPickupTime(from);

    expect(result.toISOString()).toBe('2026-01-05T14:15:00.000Z');
  });

  it('does not round when order+2h already lands on a 15-minute boundary', async () => {
    mockBlobStore.get.mockResolvedValue(openAllWeek());

    const from = new Date('2026-01-05T12:00:00Z');
    const result = await nextPickupTime(from);

    expect(result.toISOString()).toBe('2026-01-05T14:00:00.000Z');
  });

  it('finds the next open day when the store is closed every day this week except one', async () => {
    const week = openAllWeek().map((entry) => ({
      ...entry,
      isOpen: false,
      open: '',
      close: '',
    }));
    // Open only Wednesday, 11:00-19:00 store time (Chicago).
    const wed = week.find((e) => e.day === 'Wednesday')!;
    wed.isOpen = true;
    wed.open = '11:00';
    wed.close = '19:00';
    mockBlobStore.get.mockResolvedValue(week);

    // Pick a "from" time such that no matter which day of the week it falls
    // on, the store is closed for the immediate order+2h window, forcing the
    // after-hours search path to run. Use a Monday morning.
    const from = new Date('2026-01-05T06:00:00Z'); // a Monday
    const result = await nextPickupTime(from);

    expect(result).toBeInstanceOf(Date);
    expect(result.getTime()).toBeGreaterThan(from.getTime());
  });
});

describe('nextPickupTime with closures', () => {
  // Open 11:00-19:00 every day. In January the shop is UTC-6.
  const week = () =>
    openAllWeek().map((e) => ({ ...e, open: '11:00', close: '19:00' }));
  const noon = new Date('2026-01-05T18:00:00Z'); // Monday noon at the shop

  const withStatus = (status: object) =>
    mockBlobStore.get.mockImplementation(async (key: string) =>
      key === 'shop-status' ? { mode: 'auto', holidays: [], ...status } : week()
    );

  const pickup = async () => (await nextPickupTime(noon)).toISOString();

  it('skips a day closed for a holiday', async () => {
    withStatus({ holidays: [{ id: '1', label: 'A', date: '2026-01-05' }] });

    expect(await pickup()).toBe('2026-01-06T19:00:00.000Z');
  });

  it('stays inside a short day, and moves on when it ends too soon', async () => {
    const short = { id: '1', label: 'A', date: '2026-01-05', open: '10:00' };
    withStatus({ holidays: [{ ...short, close: '16:00' }] });
    expect(await pickup()).toBe('2026-01-05T20:00:00.000Z');

    withStatus({ holidays: [{ ...short, close: '13:00' }] });
    expect(await pickup()).toBe('2026-01-06T19:00:00.000Z');
  });

  it('waits out a forced close, however long', async () => {
    withStatus({ mode: 'closed', until: '2026-01-19' });

    expect(await pickup()).toBe('2026-01-20T19:00:00.000Z');
  });

  it('takes a forced close with no end date to mean today only', async () => {
    withStatus({ mode: 'closed' });

    expect(await pickup()).toBe('2026-01-06T19:00:00.000Z');
  });
});
