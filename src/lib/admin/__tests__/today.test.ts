import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/square/client', () => ({
  squareClient: { orders: { search: vi.fn() } },
}));
vi.mock('@/lib/admin/dismissedOrders', () => ({
  filterDismissed: vi.fn(async (items: unknown[]) => items),
}));
vi.mock('@/lib/backInStock', () => ({ getAllProductSummaries: vi.fn() }));
vi.mock('@/lib/email/failedEmails', () => ({
  countFailedEmails: vi.fn(),
  listFailedEmails: vi.fn(),
}));
vi.mock('@/lib/shopStatus', async (orig) => ({
  ...(await orig<typeof import('@/lib/shopStatus')>()),
  getShopStatusConfig: vi.fn(),
}));
vi.mock('@/lib/shopHours', async (orig) => ({
  ...(await orig<typeof import('@/lib/shopHours')>()),
  getShopHoursRaw: vi.fn(),
}));
vi.mock('@/lib/admin/activityLog', () => ({ listActivity: vi.fn() }));
vi.mock('@/lib/announcementBanner', async (orig) => ({
  ...(await orig<typeof import('@/lib/announcementBanner')>()),
  getAnnouncementBanner: vi.fn(),
}));

import {
  ageLabel,
  storeClock,
  describeStorefront,
  describeBanner,
  settle,
  loadOrderQueue,
  loadBackInStock,
  loadEmailIssues,
  loadAttention,
  loadStorefront,
  loadActivity,
  recentActions,
  TODAY_ACTIVITY_COUNT,
} from '../today';
import { listActivity } from '@/lib/admin/activityLog';
import type { Activity } from '@/lib/admin/activityLog';
import { squareClient } from '@/lib/square/client';
import { filterDismissed } from '@/lib/admin/dismissedOrders';
import { getAllProductSummaries } from '@/lib/backInStock';
import { countFailedEmails, listFailedEmails } from '@/lib/email/failedEmails';
import { getShopStatusConfig } from '@/lib/shopStatus';
import type { ShopStatusConfig } from '@/lib/shopStatus';
import { getShopHoursRaw } from '@/lib/shopHours';
import type { ShopHoursEntry } from '@/lib/shopHours';
import { getAnnouncementBanner } from '@/lib/announcementBanner';

// Monday 23 Nov 2026, 12:00 noon in Chicago (CST, UTC-6)
const MON_NOON = new Date('2026-11-23T18:00:00Z');
const at = (hhmm: string, day = '2026-11-23') =>
  new Date(`${day}T${hhmm}:00-06:00`);

const week = (over: Partial<Record<string, Partial<ShopHoursEntry>>> = {}) =>
  [
    'Monday',
    'Tuesday',
    'Wednesday',
    'Thursday',
    'Friday',
    'Saturday',
    'Sunday',
  ].map((day) => ({
    day,
    isOpen: day !== 'Sunday',
    open: day === 'Sunday' ? '' : '11:00',
    close: day === 'Sunday' ? '' : '19:00',
    ...(over[day] ?? {}),
  })) as ShopHoursEntry[];

const auto = (over: Partial<ShopStatusConfig> = {}): ShopStatusConfig => ({
  mode: 'auto',
  holidays: [],
  ...over,
});

describe('ageLabel', () => {
  const now = new Date('2026-11-23T12:00:00Z');
  it('says today, yesterday, days, then a date', () => {
    expect(ageLabel('2026-11-23T01:00:00Z', now)).toBe('today');
    expect(ageLabel('2026-11-22T11:00:00Z', now)).toBe('yesterday');
    expect(ageLabel('2026-11-20T12:00:00Z', now)).toBe('3d ago');
    expect(ageLabel('2026-11-10T12:00:00Z', now)).toBe('Nov 10');
  });
  it('is empty with no date, and never negative', () => {
    expect(ageLabel(null, now)).toBe('');
    expect(ageLabel('2026-11-24T12:00:00Z', now)).toBe('today');
  });
});

describe('storeClock', () => {
  it('reads the date, minutes and weekday in store time, not UTC', () => {
    expect(storeClock(MON_NOON)).toEqual({
      date: '2026-11-23',
      minutes: 720,
      weekday: 'Monday',
    });
    // 05:30 UTC is still the evening before in Chicago
    expect(storeClock(new Date('2026-11-24T05:30:00Z'))).toEqual({
      date: '2026-11-23',
      minutes: 23 * 60 + 30,
      weekday: 'Monday',
    });
    // and 06:30 UTC is just after midnight there (hour "00", not "24")
    expect(storeClock(new Date('2026-11-24T06:30:00Z'))).toEqual({
      date: '2026-11-24',
      minutes: 30,
      weekday: 'Tuesday',
    });
  });
});

describe('describeStorefront', () => {
  it('is open during regular hours, and says until when', () => {
    const v = describeStorefront(auto(), week(), MON_NOON);
    expect(v).toMatchObject({
      text: 'Open now, until 7pm (regular hours)',
      isOpen: true,
      override: false,
      canCloseToday: true,
      today: '2026-11-23',
    });
  });

  it('is closed before opening and after closing, with the time', () => {
    const early = describeStorefront(auto(), week(), at('09:30'));
    expect(early.text).toBe('Closed now, opens at 11am (regular hours)');
    expect(early.canCloseToday).toBe(true);
    const late = describeStorefront(auto(), week(), at('19:00'));
    expect(late.text).toBe('Closed now, was open until 7pm (regular hours)');
    expect(late.isOpen).toBe(false);
    expect(late.canCloseToday).toBe(false);
  });

  it('opens on the minute and closes on the minute', () => {
    expect(describeStorefront(auto(), week(), at('11:00')).isOpen).toBe(true);
    expect(describeStorefront(auto(), week(), at('18:59')).isOpen).toBe(true);
    expect(describeStorefront(auto(), week(), at('10:59')).isOpen).toBe(false);
  });

  it('is closed on a day the shop is not open', () => {
    const v = describeStorefront(auto(), week(), at('12:00', '2026-11-29'));
    expect(v).toMatchObject({
      text: 'Closed today (regular hours)',
      isOpen: false,
      canCloseToday: false,
    });
  });

  it('names a holiday', () => {
    const v = describeStorefront(
      auto({
        holidays: [{ id: '1', label: 'Thanksgiving', date: '2026-11-23' }],
      }),
      week(),
      MON_NOON
    );
    expect(v.text).toBe('Closed today (holiday: Thanksgiving)');
    expect(v.isOpen).toBe(false);
    expect(v.canCloseToday).toBe(false);
  });

  it('describes a forced override, with and without an end date', () => {
    const open = describeStorefront(
      auto({ mode: 'open', until: '2026-12-02' }),
      week(),
      at('21:00')
    );
    expect(open).toMatchObject({
      text: 'Forced open until December 2',
      isOpen: true,
      override: true,
      canCloseToday: true,
    });
    const closed = describeStorefront(
      auto({ mode: 'closed' }),
      week(),
      MON_NOON
    );
    expect(closed).toMatchObject({
      text: 'Forced closed with no end date',
      isOpen: false,
      override: true,
      canCloseToday: false,
    });
  });

  it('ignores an override whose end date has passed', () => {
    const v = describeStorefront(
      auto({ mode: 'closed', until: '2026-11-20' }),
      week(),
      MON_NOON
    );
    expect(v.override).toBe(false);
    expect(v.text).toBe('Open now, until 7pm (regular hours)');
  });

  it('a forced override lasts through its last day', () => {
    const v = describeStorefront(
      auto({ mode: 'closed', until: '2026-11-23' }),
      week(),
      MON_NOON
    );
    expect(v.override).toBe(true);
  });

  it('copes with a half hour', () => {
    const v = describeStorefront(
      auto(),
      week({ Monday: { open: '10:30', close: '17:30' } }),
      MON_NOON
    );
    expect(v.text).toBe('Open now, until 5:30pm (regular hours)');
  });
});

describe('describeBanner', () => {
  const banner = (over = {}) => ({
    text: 'Closed for the holiday',
    active: true,
    expiresAt: null as string | null,
    ...over,
  });

  it('is live when active with text and not expired', () => {
    expect(describeBanner(banner(), '2026-11-23')).toEqual({
      state: 'live',
      text: 'Closed for the holiday',
      expiresAt: null,
    });
    expect(
      describeBanner(banner({ expiresAt: '2026-11-25' }), '2026-11-23').state
    ).toBe('live');
  });

  it('is expired once its date arrives, and says what it was', () => {
    const v = describeBanner(banner({ expiresAt: '2026-11-23' }), '2026-11-23');
    expect(v.state).toBe('expired');
    expect(v.text).toBe('Closed for the holiday');
  });

  it('is off when switched off, empty, or blank', () => {
    expect(describeBanner(banner({ active: false }), '2026-11-23').state).toBe(
      'off'
    );
    expect(describeBanner(banner({ text: '   ' }), '2026-11-23').state).toBe(
      'off'
    );
    expect(
      describeBanner(
        banner({ active: false, expiresAt: '2026-01-01' }),
        '2026-11-23'
      ).state
    ).toBe('off');
  });
});

const entry = (action: string, n = 0): Activity => ({
  at: `2026-11-29T1${n % 10}:00:00.000Z`,
  who: 'Tyler',
  action,
  summary: `${action} ${n}`,
});

describe('recent activity band (plan 253)', () => {
  beforeEach(() => {
    // Braces matter: a function returned from beforeEach is run as its cleanup
    vi.mocked(listActivity).mockReset();
  });

  it('leaves out sign-ins and keeps the newest five of the rest', () => {
    const entries = [
      entry('login', 1),
      entry('hours.save', 2),
      entry('login', 3),
      ...Array.from({ length: 8 }, (_, i) => entry('order.ship', i + 4)),
    ];
    const shown = recentActions(entries);
    expect(shown).toHaveLength(TODAY_ACTIVITY_COUNT);
    expect(shown.some((e) => e.action === 'login')).toBe(false);
    expect(shown[0].action).toBe('hours.save');
  });

  it('reads past a run of sign-ins to find real actions', async () => {
    vi.mocked(listActivity).mockResolvedValue([
      ...Array.from({ length: 30 }, (_, i) => entry('login', i)),
      entry('banner.save', 1),
    ]);
    expect(await loadActivity()).toEqual({
      ok: true,
      value: [expect.objectContaining({ action: 'banner.save' })],
    });
    expect(listActivity).toHaveBeenCalledWith(40);
  });

  it('says it failed instead of rejecting when the log cannot be read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(listActivity).mockImplementation(async () => {
      throw new Error('blobs down');
    });
    expect(await loadActivity()).toEqual({ ok: false });
  });
});

describe('settle', () => {
  it('wraps a result, and turns a throw into a failed band', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await settle(async () => 5)).toEqual({ ok: true, value: 5 });
    expect(
      await settle(async () => {
        throw new Error('boom');
      })
    ).toEqual({ ok: false });
    quiet.mockRestore();
  });
});

const order = (id: string, createdAt: string, paid = true) => ({
  id,
  createdAt,
  tenders: paid ? [{ id: 't' }] : [],
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(filterDismissed).mockImplementation(
    async (items: unknown[]) => items as never
  );
});

describe('loadOrderQueue', () => {
  it('counts paid orders and reports the oldest', async () => {
    vi.mocked(squareClient.orders.search).mockResolvedValue({
      orders: [
        order('A', '2026-11-20T15:00:00Z'),
        order('B', '2026-11-21T15:00:00Z'),
        order('C', '2026-11-19T15:00:00Z', false),
      ],
    } as never);
    expect(await loadOrderQueue('shipping')).toEqual({
      count: 2,
      oldestIso: '2026-11-20T15:00:00Z',
    });
  });

  it('leaves out orders hidden with Hide, so it matches the list', async () => {
    vi.mocked(squareClient.orders.search).mockResolvedValue({
      orders: [
        order('A', '2026-11-20T15:00:00Z'),
        order('B', '2026-11-21T15:00:00Z'),
      ],
    } as never);
    vi.mocked(filterDismissed).mockImplementation((async (
      items: { orderId: string }[]
    ) => items.filter((i) => i.orderId !== 'A')) as never);
    expect(await loadOrderQueue('pickup')).toEqual({
      count: 1,
      oldestIso: '2026-11-21T15:00:00Z',
    });
  });

  it('is calm and empty with nothing waiting', async () => {
    vi.mocked(squareClient.orders.search).mockResolvedValue({} as never);
    expect(await loadOrderQueue('shipping')).toEqual({
      count: 0,
      oldestIso: null,
    });
  });

  it('asks Square for the right fulfillments for each list', async () => {
    vi.mocked(squareClient.orders.search).mockResolvedValue({} as never);
    await loadOrderQueue('shipping');
    await loadOrderQueue('pickup');
    const filters = vi
      .mocked(squareClient.orders.search)
      .mock.calls.map(([arg]) => arg?.query?.filter?.fulfillmentFilter);
    expect(filters[0]).toEqual({
      fulfillmentTypes: ['SHIPMENT'],
      fulfillmentStates: ['PROPOSED'],
    });
    expect(filters[1]).toEqual({
      fulfillmentTypes: ['PICKUP'],
      fulfillmentStates: ['PROPOSED', 'RESERVED', 'PREPARED'],
    });
  });
});

describe('loadBackInStock / loadEmailIssues', () => {
  it('counts a product once however many sizes are waiting', async () => {
    const size = (variationId: string) => ({
      productId: 'p1',
      variationId,
      productTitle: `A — ${variationId}`,
      productUrl: '/a',
      count: 1,
      subscribers: [{ email: 'a@x.test', submittedAt: '2026-11-05T10:00:00Z' }],
    });
    vi.mocked(getAllProductSummaries).mockResolvedValue([size('M'), size('L')]);

    expect(await loadBackInStock()).toMatchObject({ count: 2, products: 1 });
  });

  it('totals subscribers and finds the oldest request', async () => {
    vi.mocked(getAllProductSummaries).mockResolvedValue([
      {
        productId: 'p1',
        variationId: 'v1',
        productTitle: 'A',
        productUrl: '/a',
        count: 2,
        subscribers: [
          { email: 'a@x.test', submittedAt: '2026-11-05T10:00:00Z' },
          { email: 'b@x.test', submittedAt: '2026-11-02T10:00:00Z' },
        ],
      },
      {
        productId: 'p2',
        variationId: 'v2',
        productTitle: 'B',
        productUrl: '/b',
        count: 1,
        subscribers: [
          { email: 'c@x.test', submittedAt: '2026-11-08T10:00:00Z' },
        ],
      },
    ]);
    expect(await loadBackInStock()).toEqual({
      count: 3,
      products: 2,
      oldestIso: '2026-11-02T10:00:00Z',
    });
  });

  it('does not list records when there are no failed emails', async () => {
    vi.mocked(countFailedEmails).mockResolvedValue(0);
    expect(await loadEmailIssues()).toEqual({ count: 0, oldestIso: null });
    expect(listFailedEmails).not.toHaveBeenCalled();
  });

  it('counts exactly and dates the oldest from a capped page', async () => {
    vi.mocked(countFailedEmails).mockResolvedValue(130);
    vi.mocked(listFailedEmails).mockResolvedValue([
      { failedAt: '2026-11-22T10:00:00Z' },
      { failedAt: '2026-11-18T10:00:00Z' },
    ] as never);
    expect(await loadEmailIssues()).toEqual({
      count: 130,
      oldestIso: '2026-11-18T10:00:00Z',
    });
    expect(listFailedEmails).toHaveBeenCalledWith({ limit: 100 });
  });
});

describe('loadAttention', () => {
  it('keeps the bands that worked when Square is down', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(squareClient.orders.search).mockRejectedValue(
      new Error('Square is down')
    );
    vi.mocked(getAllProductSummaries).mockResolvedValue([]);
    vi.mocked(countFailedEmails).mockResolvedValue(0);

    const result = await loadAttention();
    expect(result.shipping).toEqual({ ok: false });
    expect(result.pickups).toEqual({ ok: false });
    expect(result.backInStock).toEqual({
      ok: true,
      value: { count: 0, oldestIso: null, products: 0 },
    });
    expect(result.emailIssues).toEqual({
      ok: true,
      value: { count: 0, oldestIso: null },
    });
    quiet.mockRestore();
  });

  it('never rejects, even when every source does', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(squareClient.orders.search).mockRejectedValue(new Error('x'));
    vi.mocked(getAllProductSummaries).mockRejectedValue(new Error('x'));
    vi.mocked(countFailedEmails).mockRejectedValue(new Error('x'));
    const result = await loadAttention();
    expect(Object.values(result).every((b) => b.ok === false)).toBe(true);
    quiet.mockRestore();
  });
});

describe('loadStorefront', () => {
  it('describes the status and the banner from stored config', async () => {
    vi.mocked(getShopStatusConfig).mockResolvedValue(auto());
    vi.mocked(getShopHoursRaw).mockResolvedValue(week());
    vi.mocked(getAnnouncementBanner).mockResolvedValue({
      text: 'Sale Saturday',
      active: true,
      expiresAt: null,
    });
    const result = await loadStorefront(MON_NOON);
    expect(result).toMatchObject({
      ok: true,
      value: {
        status: { text: 'Open now, until 7pm (regular hours)' },
        banner: { state: 'live', text: 'Sale Saturday' },
      },
    });
  });

  it('is a failed band, not a throw, when storage fails', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(getShopStatusConfig).mockRejectedValue(new Error('blobs'));
    vi.mocked(getShopHoursRaw).mockResolvedValue(week());
    vi.mocked(getAnnouncementBanner).mockResolvedValue({
      text: '',
      active: false,
      expiresAt: null,
    });
    expect(await loadStorefront(MON_NOON)).toEqual({ ok: false });
    quiet.mockRestore();
  });
});
