import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/square/client', () => ({
  squareClient: { orders: { search: vi.fn() } },
}));
vi.mock('@/lib/admin/dismissedOrders', () => ({
  filterDismissed: vi.fn(async (items: unknown[]) => items),
}));
vi.mock('@/lib/backInStock', () => ({ getAllProductSummaries: vi.fn() }));
vi.mock('@/lib/email/failedEmails', () => ({ listFailedEmails: vi.fn() }));
vi.mock('@/lib/square/inventory', () => ({
  checkBulkInventoryWithUnknown: vi.fn(),
}));
vi.mock('@/lib/admin/readyEmails', () => ({ readyEmails: vi.fn() }));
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
  storeClock,
  describeStorefront,
  describeBanner,
  settle,
  loadOrderQueue,
  loadToDo,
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
import { listFailedEmails } from '@/lib/email/failedEmails';
import { checkBulkInventoryWithUnknown } from '@/lib/square/inventory';
import { readyEmails } from '@/lib/admin/readyEmails';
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

const fulfilled = (
  id: string,
  type: 'SHIPMENT' | 'PICKUP',
  name: string,
  paid = true
) => ({
  id,
  createdAt: '2026-11-20T15:00:00Z',
  tenders: paid ? [{ id: 't' }] : [],
  lineItems: [{ name: 'Test Deck', quantity: '1', catalogObjectId: 'v' }],
  fulfillments: [
    type === 'SHIPMENT'
      ? { type, shipmentDetails: { recipient: { displayName: name } } }
      : {
          type,
          pickupDetails: {
            recipient: { displayName: name },
            pickupAt: '2026-11-23T20:00:00Z',
          },
        },
  ],
});

const size = (variationId: string, count = 1) => ({
  productId: 'p1',
  variationId,
  productTitle: `Test Tee ${variationId}`,
  productUrl: '/a',
  count,
  subscribers: [],
});

const failedEmail = (id: string, failedAt: string, over = {}) => ({
  orderId: id,
  order: { id },
  contact: { name: 'Ada Shipper', email: 'ada@x.test' },
  failedAt,
  error: 'Resend failed',
  ...over,
});

describe('loadToDo', () => {
  /** Shipping and pick up are two searches; answer each with its own orders. */
  const ordersAre = (shipping: unknown[], pickup: unknown[]) =>
    vi.mocked(squareClient.orders.search).mockImplementation((async (arg: {
      query: { filter: { fulfillmentFilter: { fulfillmentTypes: string[] } } };
    }) => ({
      orders:
        arg.query.filter.fulfillmentFilter.fulfillmentTypes[0] === 'SHIPMENT'
          ? shipping
          : pickup,
    })) as never);

  const stockIs = (inventory: Record<string, number>, unknown: string[] = []) =>
    vi
      .mocked(checkBulkInventoryWithUnknown)
      .mockResolvedValue({ inventory, unknown });

  beforeEach(() => {
    ordersAre([], []);
    stockIs({});
    vi.mocked(getAllProductSummaries).mockResolvedValue([]);
    vi.mocked(listFailedEmails).mockResolvedValue([]);
    vi.mocked(readyEmails).mockResolvedValue(new Map());
  });

  const value = <T>(band: { ok: boolean; value?: T }) => band.value as T;

  it('is three empty bands with nothing waiting', async () => {
    expect(await loadToDo()).toEqual({
      emails: { ok: true, value: [] },
      orders: { ok: true, value: [] },
      restock: { ok: true, value: [] },
    });
  });

  it('lists shipping before pick ups, without unpaid or hidden orders', async () => {
    ordersAre(
      [
        fulfilled('SHIP0001', 'SHIPMENT', 'Ada'),
        fulfilled('SHIP0002', 'SHIPMENT', 'Unpaid', false),
        fulfilled('SHIP0003', 'SHIPMENT', 'Hidden'),
      ],
      [fulfilled('PICK0001', 'PICKUP', 'Pat')]
    );
    vi.mocked(filterDismissed).mockImplementation((async (
      items: { orderId: string }[]
    ) => items.filter((i) => i.orderId !== 'SHIP0003')) as never);
    vi.mocked(readyEmails).mockResolvedValue(
      new Map([
        ['PICK0001', { orderId: 'PICK0001', sentAt: '2020-11-22T18:00:00Z' }],
      ])
    );

    expect(value((await loadToDo()).orders)).toEqual([
      {
        kind: 'ship',
        orderId: 'SHIP0001',
        name: 'Ada',
        summary: 'Test Deck',
        since: '2026-11-20T15:00:00Z',
        readyBy: '',
        told: '',
      },
      {
        kind: 'pickup',
        orderId: 'PICK0001',
        name: 'Pat',
        summary: 'Test Deck',
        since: '2026-11-20T15:00:00Z',
        readyBy: '2026-11-23T20:00:00Z',
        told: 'Told Nov 22',
      },
    ]);
  });

  it('lists failed emails, newest first, with what is needed to fix them', async () => {
    vi.mocked(listFailedEmails).mockResolvedValue([
      failedEmail('ORDER0000000OLD', '2026-11-18T10:00:00Z'),
      failedEmail('ORDER0000000NEW', '2026-11-22T10:00:00Z', {
        emailType: 'shipping-confirmation',
        carrier: 'USPS',
        trackingNumber: '9400',
        contact: {},
      }),
    ] as never);
    expect(value((await loadToDo()).emails)).toEqual([
      {
        kind: 'email',
        orderId: 'ORDER0000000NEW',
        name: 'Unknown customer',
        emailType: 'shipping-confirmation',
        since: '2026-11-22T10:00:00Z',
        email: '',
        error: 'Resend failed',
        tracking: 'USPS 9400',
      },
      expect.objectContaining({
        orderId: 'ORDER0000000OLD',
        name: 'Ada Shipper',
        emailType: 'order-confirmation',
        email: 'ada@x.test',
        tracking: '',
      }),
    ]);
    expect(listFailedEmails).toHaveBeenCalledWith({ limit: 100 });
  });

  it('lists only the sizes that are in stock right now', async () => {
    vi.mocked(getAllProductSummaries).mockResolvedValue([
      size('BACK', 2),
      size('OUT'),
      size('UNSURE'),
      size(''),
    ]);
    stockIs({ BACK: 5, OUT: 0, UNSURE: 3 }, ['UNSURE']);
    expect(value((await loadToDo()).restock)).toEqual([
      {
        kind: 'restock',
        productId: 'p1',
        variationId: 'BACK',
        title: 'Test Tee BACK',
        waiting: 2,
        inStock: 5,
      },
    ]);
    expect(checkBulkInventoryWithUnknown).toHaveBeenCalledWith([
      'BACK',
      'OUT',
      'UNSURE',
    ]);
  });

  it('does not call it quiet when no stock could be checked', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(getAllProductSummaries).mockResolvedValue([size('M')]);
    stockIs({ M: 0 }, ['M']);
    expect((await loadToDo()).restock).toEqual({ ok: false });
    quiet.mockRestore();
  });

  it('lets each band fail on its own, and never rejects', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(squareClient.orders.search).mockRejectedValue(new Error('x'));
    const squareDown = await loadToDo();
    expect(squareDown.orders).toEqual({ ok: false });
    expect(squareDown.emails.ok).toBe(true);
    expect(squareDown.restock.ok).toBe(true);

    ordersAre([], []);
    vi.mocked(listFailedEmails).mockRejectedValue(new Error('x'));
    vi.mocked(getAllProductSummaries).mockRejectedValue(new Error('x'));
    const blobsDown = await loadToDo();
    expect(blobsDown.emails).toEqual({ ok: false });
    expect(blobsDown.restock).toEqual({ ok: false });
    expect(blobsDown.orders.ok).toBe(true);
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
