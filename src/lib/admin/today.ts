/**
 * Data for the Today page (plan 247): what needs Tyler, and what customers see
 * right now. Each band loads on its own and never throws, so a Square outage
 * takes down the orders bands and nothing else; the page shows the others.
 *
 * The describing functions are pure (they take `now` and the stored config), so
 * "open now, until 7pm" and the banner states are unit tested without a clock.
 */
import { squareClient } from '@/lib/square/client';
import { filterDismissed } from '@/lib/admin/dismissedOrders';
import { isPaid } from '@/lib/admin/orders';
import { getAllProductSummaries } from '@/lib/backInStock';
import { countFailedEmails, listFailedEmails } from '@/lib/email/failedEmails';
import { getShopStatusConfig, resolveShopStatus } from '@/lib/shopStatus';
import type { ShopStatusConfig } from '@/lib/shopStatus';
import { formatMonthDay } from '@/lib/shopStatus';
import { getShopHoursRaw, formatTime } from '@/lib/shopHours';
import type { ShopHoursEntry } from '@/lib/shopHours';
import { getAnnouncementBanner } from '@/lib/announcementBanner';
import { bannerStatus } from '@/lib/admin/storefront';
import type { AnnouncementBanner } from '@/lib/announcementBanner';
import { listActivity } from '@/lib/admin/activityLog';
import type { Activity } from '@/lib/admin/activityLog';

const STORE_TIMEZONE = 'America/Chicago';

// ── A band that failed says so; it does not take the page with it ─────────────

export type Band<T> = { ok: true; value: T } | { ok: false };

export async function settle<T>(work: () => Promise<T>): Promise<Band<T>> {
  try {
    return { ok: true, value: await work() };
  } catch (err) {
    console.error('[admin/today] band failed:', err);
    return { ok: false };
  }
}

// ── Recent activity ───────────────────────────────────────────────────────────

export const TODAY_ACTIVITY_COUNT = 5;

/**
 * The few latest actions worth a glance on Today. Sign-ins are left out: they are
 * in the full log, but one every visit would crowd out what was actually changed.
 */
export function recentActions(
  entries: Activity[],
  count = TODAY_ACTIVITY_COUNT
): Activity[] {
  return entries.filter((e) => e.action !== 'login').slice(0, count);
}

/** Reads past a few sign-ins to find five real actions; never rejects. */
export function loadActivity(): Promise<Band<Activity[]>> {
  return settle(async () => recentActions(await listActivity(40)));
}

// ── Needs attention ───────────────────────────────────────────────────────────

export interface Queue {
  count: number;
  /** ISO time of the oldest waiting item, or null when none. */
  oldestIso: string | null;
}

/** "today", "yesterday", "3d ago", then a short date. */
export function ageLabel(iso: string | null, now: Date = new Date()): string {
  if (!iso) return '';
  const then = new Date(iso);
  const days = Math.floor((now.getTime() - then.getTime()) / 86_400_000);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days}d ago`;
  return then.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

type OrderQueueKind = 'shipping' | 'pickup';

const QUERY: Record<OrderQueueKind, { types: string[]; states: string[] }> = {
  shipping: { types: ['SHIPMENT'], states: ['PROPOSED'] },
  pickup: {
    types: ['PICKUP'],
    states: ['PROPOSED', 'RESERVED', 'PREPARED'],
  },
};

/**
 * The same list the order page shows: open, paid, and not hidden with Hide. So
 * the number here is the number there.
 */
export async function loadOrderQueue(kind: OrderQueueKind): Promise<Queue> {
  const { types, states } = QUERY[kind];
  const result = await squareClient.orders.search({
    locationIds: [import.meta.env.PUBLIC_SQUARE_LOCATION_ID],
    query: {
      filter: {
        fulfillmentFilter: {
          fulfillmentTypes: types as ('SHIPMENT' | 'PICKUP')[],
          fulfillmentStates: states as ('PROPOSED' | 'RESERVED' | 'PREPARED')[],
        },
        stateFilter: { states: ['OPEN'] },
      },
      sort: { sortField: 'CREATED_AT', sortOrder: 'ASC' },
    },
  });
  const shown = await filterDismissed(
    (result.orders ?? [])
      .filter(isPaid)
      .map((order) => ({ orderId: order.id ?? '', order }))
  );
  return {
    count: shown.length,
    oldestIso: shown[0]?.order.createdAt ?? null,
  };
}

export async function loadBackInStock(): Promise<Queue & { products: number }> {
  const summaries = await getAllProductSummaries();
  const subscribers = summaries.flatMap((p) => p.subscribers);
  const oldest = subscribers
    .map((s) => s.submittedAt)
    .filter(Boolean)
    .sort()[0];
  return {
    count: subscribers.length,
    oldestIso: oldest ?? null,
    // A summary is one size; count each product once.
    products: new Set(summaries.map((s) => s.productId)).size,
  };
}

// Reading every record only to find the oldest is wasteful; the count is exact
// and the oldest is taken from the first page.
const EMAIL_PAGE = 100;

export async function loadEmailIssues(): Promise<Queue> {
  const count = await countFailedEmails();
  if (count === 0) return { count: 0, oldestIso: null };
  const records = await listFailedEmails({ limit: EMAIL_PAGE });
  const oldest = records
    .map((r) => r.failedAt)
    .filter(Boolean)
    .sort()[0];
  return { count, oldestIso: oldest ?? null };
}

export interface Attention {
  shipping: Band<Queue>;
  pickups: Band<Queue>;
  backInStock: Band<Queue & { products: number }>;
  emailIssues: Band<Queue>;
}

/** All four at once; never rejects. */
export async function loadAttention(): Promise<Attention> {
  const [shipping, pickups, backInStock, emailIssues] = await Promise.all([
    settle(() => loadOrderQueue('shipping')),
    settle(() => loadOrderQueue('pickup')),
    settle(loadBackInStock),
    settle(loadEmailIssues),
  ]);
  return { shipping, pickups, backInStock, emailIssues };
}

// ── Storefront right now ──────────────────────────────────────────────────────

export interface StoreClock {
  /** "YYYY-MM-DD" in store time. */
  date: string;
  /** Minutes since midnight in store time. */
  minutes: number;
  weekday: string;
}

export function storeClock(now: Date): StoreClock {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: STORE_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      weekday: 'long',
      hourCycle: 'h23',
    })
      .formatToParts(now)
      .map((p) => [p.type, p.value])
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
    weekday: parts.weekday,
  };
}

const toMinutes = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + (m || 0);
};

export interface StorefrontView {
  /** One sentence for the page: "Open now, until 7pm (regular hours)". */
  text: string;
  isOpen: boolean;
  /** A manual override is in force (so "back to regular hours" makes sense). */
  override: boolean;
  /** Offer "Close shop for today": it is not already closed by an override or a holiday. */
  canCloseToday: boolean;
  /** "YYYY-MM-DD" today in store time, for the close-for-today post. */
  today: string;
}

export function describeStorefront(
  config: ShopStatusConfig,
  hours: ShopHoursEntry[],
  now: Date
): StorefrontView {
  const clock = storeClock(now);
  const resolved = resolveShopStatus(config, clock.date);
  const base = { today: clock.date };

  if (resolved.source === 'override') {
    const open = resolved.status === 'open';
    const until = config.until
      ? `until ${formatMonthDay(config.until.slice(5))}`
      : 'with no end date';
    return {
      ...base,
      text: `Forced ${open ? 'open' : 'closed'} ${until}`,
      isOpen: open,
      override: true,
      canCloseToday: open,
    };
  }

  if (resolved.source === 'holiday') {
    return {
      ...base,
      text: `Closed today (holiday: ${resolved.label})`,
      isOpen: false,
      override: false,
      canCloseToday: false,
    };
  }

  const entry = hours.find((h) => h.day === clock.weekday);
  if (!entry?.isOpen || !entry.open || !entry.close) {
    return {
      ...base,
      text: 'Closed today (regular hours)',
      isOpen: false,
      override: false,
      canCloseToday: false,
    };
  }
  const opens = toMinutes(entry.open);
  const closes = toMinutes(entry.close);
  if (clock.minutes < opens) {
    return {
      ...base,
      text: `Closed now, opens at ${formatTime(entry.open)} (regular hours)`,
      isOpen: false,
      override: false,
      canCloseToday: true,
    };
  }
  if (clock.minutes >= closes) {
    return {
      ...base,
      text: `Closed now, was open until ${formatTime(entry.close)} (regular hours)`,
      isOpen: false,
      override: false,
      canCloseToday: false,
    };
  }
  return {
    ...base,
    text: `Open now, until ${formatTime(entry.close)} (regular hours)`,
    isOpen: true,
    override: false,
    canCloseToday: true,
  };
}

export interface BannerView {
  state: 'live' | 'expired' | 'off';
  text: string;
  /** "YYYY-MM-DD" it stops showing, when set. */
  expiresAt: string | null;
}

export function describeBanner(
  banner: AnnouncementBanner,
  today: string
): BannerView {
  return {
    state: bannerStatus(banner, today).state,
    text: banner.text.trim(),
    expiresAt: banner.expiresAt,
  };
}

export interface Storefront {
  status: StorefrontView;
  banner: BannerView;
}

/** Two Blobs reads; never rejects. */
export async function loadStorefront(
  now: Date = new Date()
): Promise<Band<Storefront>> {
  return settle(async () => {
    const [config, hours, banner] = await Promise.all([
      getShopStatusConfig(),
      getShopHoursRaw(),
      getAnnouncementBanner(),
    ]);
    const status = describeStorefront(config, hours, now);
    return { status, banner: describeBanner(banner, status.today) };
  });
}
