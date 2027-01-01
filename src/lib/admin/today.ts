/**
 * Data for the Today page (plans 247, 264): what needs Tyler, and what customers
 * see right now. Each band loads on its own and never throws, so a Square outage
 * takes down the orders and nothing else; the page shows the others.
 *
 * The describing functions are pure (they take `now` and the stored config), so
 * "open now, until 7pm" and the banner states are unit tested without a clock.
 */
import type { AdminOrder } from '@/lib/admin/orders';
import { squareClient } from '@/lib/square/client';
import { checkBulkInventoryWithUnknown } from '@/lib/square/inventory';
import { filterDismissed } from '@/lib/admin/dismissedOrders';
import { isPaid } from '@/lib/admin/orders';
import { loadOpenOrders } from '@/lib/admin/orderLists';
import { readyEmails } from '@/lib/admin/readyEmails';
import { getAllProductSummaries } from '@/lib/backInStock';
import { listFailedEmails } from '@/lib/email/failedEmails';
import { getShopStatusConfig, resolveShopStatus } from '@/lib/shopStatus';
import type { ShopStatusConfig } from '@/lib/shopStatus';
import { formatMonthDay } from '@/lib/shopStatus';
import { getShopHoursRaw, formatTime } from '@/lib/shopHours';
import type { ShopHoursEntry } from '@/lib/shopHours';
import { getAnnouncementBanner } from '@/lib/announcementBanner';
import { getSalePageVisible } from '@/lib/saleVisibility';
import { bannerStatus, groupHolidays } from '@/lib/admin/storefront';
import { closureNotice } from '@/lib/openStatus';
import type { ClosureNotice } from '@/lib/openStatus';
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
  return settle(async () => {
    const entries = await listActivity(40);
    const distinct = entries.filter((entry, i) => {
      const before = entries[i - 1];
      return (
        !before || before.summary !== entry.summary || before.who !== entry.who
      );
    });
    return recentActions(distinct);
  });
}

// ── The number on Orders ──────────────────────────────────────────────────────

export interface Queue {
  count: number;
  /** ISO time of the oldest waiting item, or null when none. */
  oldestIso: string | null;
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

// ── To do ─────────────────────────────────────────────────────────────────────

export interface EmailToDo {
  kind: 'email';
  orderId: string;
  name: string;
  emailType: 'order-confirmation' | 'shipping-confirmation';
  /** ISO time it failed. */
  since: string;
  email: string;
  /** As the email service said it; `explainEmailError` puts it in words. */
  error: string;
  /** Carrier and number on a shipping email, else empty. */
  tracking: string;
}

/** The whole order, so its row on Today can finish it. */
export interface OrderToDo {
  kind: 'ship' | 'pickup';
  order: AdminOrder;
  readySentAt?: string;
  remindedAt?: string;
}

export interface RestockToDo {
  kind: 'restock';
  productId: string;
  variationId: string;
  title: string;
  waiting: number;
  inStock: number;
}

export type ToDo = EmailToDo | OrderToDo | RestockToDo;

/** Each record is a separate Blobs read, so Today shows a bounded number. */
export const EMAIL_TODO_LIMIT = 100;

/** Newest failure first. */
async function emailToDo(): Promise<EmailToDo[]> {
  const records = await listFailedEmails({ limit: EMAIL_TODO_LIMIT });
  return records
    .map((r): EmailToDo => ({
      kind: 'email',
      orderId: r.orderId,
      name: r.contact?.name || 'Unknown customer',
      emailType: r.emailType ?? 'order-confirmation',
      since: r.failedAt ?? '',
      email: r.contact?.email ?? '',
      error: r.error,
      tracking:
        r.emailType === 'shipping-confirmation'
          ? [r.carrier, r.trackingNumber].filter(Boolean).join(' ')
          : '',
    }))
    .sort((a, b) => b.since.localeCompare(a.since));
}

/** The same orders the two lists show: to ship, oldest first, then pick ups. */
async function orderToDo(): Promise<OrderToDo[]> {
  const [shipping, pickups] = await Promise.all([
    loadOpenOrders('shipping'),
    loadOpenOrders('pickup'),
  ]);
  const told = await readyEmails(pickups.map((o) => o.orderId));
  return [...shipping, ...pickups].map((o) => {
    const mark = told.get(o.orderId);
    return {
      kind: o.type === 'PICKUP' ? 'pickup' : 'ship',
      order: o,
      readySentAt: mark?.sentAt,
      remindedAt: mark?.remindedAt,
    };
  });
}

/** Sizes people are waiting on that can be bought right now. */
async function restockToDo(): Promise<RestockToDo[]> {
  const waiting = (await getAllProductSummaries()).filter((s) => s.variationId);
  if (waiting.length === 0) return [];
  const ids = waiting.map((s) => s.variationId);
  const { inventory, unknown } = await checkBulkInventoryWithUnknown(ids);
  const unsure = new Set(unknown);
  // Nothing checked is not the same as nothing back.
  if (ids.every((id) => unsure.has(id))) {
    throw new Error('Could not check stock for any size people wait on');
  }
  return waiting.flatMap((s) => {
    const inStock = inventory[s.variationId] ?? 0;
    if (inStock <= 0 || unsure.has(s.variationId)) return [];
    return [
      {
        kind: 'restock' as const,
        productId: s.productId,
        variationId: s.variationId,
        title: s.productTitle,
        waiting: s.count,
        inStock,
      },
    ];
  });
}

/** All three at once; never rejects. */
export async function loadToDo(): Promise<{
  emails: Band<EmailToDo[]>;
  orders: Band<OrderToDo[]>;
  restock: Band<RestockToDo[]>;
}> {
  const [emails, orders, restock] = await Promise.all([
    settle(emailToDo),
    settle(orderToDo),
    settle(restockToDo),
  ]);
  return { emails, orders, restock };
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

  if (resolved.source === 'holiday' && resolved.status === 'closed') {
    return {
      ...base,
      text: `Closed today (holiday: ${resolved.label})`,
      isOpen: false,
      override: false,
      canCloseToday: false,
    };
  }

  // A short day has its own hours in place of the weekday's
  const short = resolved.source === 'holiday' ? resolved : null;
  const entry = short
    ? { isOpen: true, open: short.open, close: short.close }
    : hours.find((h) => h.day === clock.weekday);
  const why = short ? `(short day: ${short.label})` : '(regular hours)';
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
      text: `Closed now, opens at ${formatTime(entry.open)} ${why}`,
      isOpen: false,
      override: false,
      canCloseToday: true,
    };
  }
  if (clock.minutes >= closes) {
    return {
      ...base,
      text: `Closed now, was open until ${formatTime(entry.close)} ${why}`,
      isOpen: false,
      override: false,
      canCloseToday: false,
    };
  }
  return {
    ...base,
    text: `Open now, until ${formatTime(entry.close)} ${why}`,
    isOpen: true,
    override: false,
    canCloseToday: true,
  };
}

export interface BannerView {
  state: 'live' | 'expired' | 'off';
  /** The switch itself: on with no message, or expired, shows nothing. */
  active: boolean;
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
    active: banner.active,
    text: banner.text.trim(),
    expiresAt: banner.expiresAt,
  };
}

/** What the week list cannot say: today's exception and the next holiday. */
export function describeClosures(config: ShopStatusConfig, now: Date) {
  const { date: today, weekday } = storeClock(now);
  const resolved = resolveShopStatus(config, today);
  const todayException =
    resolved.source === 'auto'
      ? null
      : resolved.source === 'override'
        ? `${resolved.status === 'open' ? 'Open' : 'Closed'} (set by hand)`
        : resolved.status === 'short'
          ? `${formatTime(resolved.open)} to ${formatTime(resolved.close)} (${resolved.label})`
          : `Closed (${resolved.label})`;
  const next = groupHolidays(config.holidays, today).upcoming.find(
    (h) => h.next > today
  );
  return {
    weekday,
    todayException,
    nextHoliday: next
      ? { label: next.label, date: next.next, short: Boolean(next.open) }
      : null,
  };
}

export interface Storefront {
  status: StorefrontView;
  banner: BannerView;
  /** A closure's words, on the site in place of the banner. */
  notice: ClosureNotice | null;
  /** The next holiday after today. */
  nextHoliday: { label: string; date: string; short: boolean } | null;
  /** Today's holiday or forced close, for the week list; null on a usual day. */
  todayException: string | null;
  /** "Friday" */
  weekday: string;
  /** Whether the Sale link is in the site's menu. */
  saleShown: boolean;
}

/** A few Blobs reads; never rejects. */
export async function loadStorefront(
  now: Date = new Date()
): Promise<Band<Storefront>> {
  return settle(async () => {
    const [config, hours, banner, saleShown] = await Promise.all([
      getShopStatusConfig(),
      getShopHoursRaw(),
      getAnnouncementBanner(),
      getSalePageVisible(),
    ]);
    const status = describeStorefront(config, hours, now);
    return {
      status,
      banner: describeBanner(banner, status.today),
      notice: closureNotice(config, status.today),
      ...describeClosures(config, now),
      saleShown,
    };
  });
}
