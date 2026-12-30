import { getShopHoursRaw } from '@/lib/shopHours';
import type { ShopHoursEntry } from '@/lib/shopHours';
import { getShopStatusConfig, resolveShopStatus } from '@/lib/shopStatus';
import type { ShopStatusConfig } from '@/lib/shopStatus';
import { shopClock } from '@/lib/openStatus';

// Store timezone for business hours calculations
const STORE_TIMEZONE = 'America/Chicago';

// How far ahead to look, so a long closure still gets a real opening day.
const SEARCH_DAYS = 90;

/** "HH:MM" as a fractional hour, for simple comparison. */
function toHour(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h + m / 60;
}

/**
 * The hours the shop keeps on the day `date` falls on, or null if it is closed:
 * a forced open or closed, then a holiday or short day, then the weekly hours.
 * A forced close with no end date only closes the day of ordering (`orderDay`):
 * nobody knows when it will be lifted.
 * DAYS_OF_WEEK in shopHours is Mon(0)…Sun(6), hence (jsDay + 6) % 7.
 */
function storeHoursOn(
  date: Date,
  orderDay: string,
  hoursData: ShopHoursEntry[],
  status: ShopStatusConfig
): { open: number; close: number } | null {
  const day = shopClock(date).date;
  const forced =
    status.mode === 'closed' && !status.until
      ? { ...status, until: orderDay }
      : status;
  const resolved = resolveShopStatus(forced, day);
  if (resolved.source !== 'auto') {
    if (resolved.status === 'closed') return null;
    if (resolved.status === 'short') {
      return { open: toHour(resolved.open), close: toHour(resolved.close) };
    }
  }
  const entry = hoursData[(storeTimeOf(date).jsDay + 6) % 7];
  if (!entry?.isOpen || !entry.open || !entry.close) return null;
  return { open: toHour(entry.open), close: toHour(entry.close) };
}

/**
 * Return the day-of-week and hour-of-day for a UTC Date in the store timezone.
 */
export function storeTimeOf(date: Date): { jsDay: number; hour: number } {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: STORE_TIMEZONE,
    weekday: 'short',
    hour: 'numeric',
    minute: 'numeric',
    hour12: false,
  });
  const parts = fmt.formatToParts(date);
  const wd = parts.find((p) => p.type === 'weekday')?.value ?? 'Sun';
  const hr = parseInt(parts.find((p) => p.type === 'hour')?.value ?? '0', 10);
  const mn = parseInt(parts.find((p) => p.type === 'minute')?.value ?? '0', 10);
  const dayMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  // Fractional hour (e.g. 6:30 PM -> 18.5) to match storeHoursForDay's format
  return { jsDay: dayMap[wd] ?? 0, hour: hr + mn / 60 };
}

/**
 * Round a Date up to the next 15-minute boundary.
 * e.g. 2:07 PM → 2:15 PM, 2:00 PM → 2:00 PM (already on boundary)
 */
function roundUpTo15(date: Date): Date {
  const ms = date.getTime();
  const interval = 15 * 60 * 1000;
  const remainder = ms % interval;
  return remainder === 0 ? new Date(ms) : new Date(ms + (interval - remainder));
}

/**
 * Return the earliest time that is:
 *   (a) at least 2 hours from `from`, rounded up to the next 15-minute mark, AND
 *   (b) during store business hours (the live admin-managed schedule, with
 *       holidays, short days and a forced close applied).
 *
 * When ordering during store hours, the window starts from the order time.
 * When ordering after close (or before open), the 2-hour window starts from
 * the next time the store opens — so open+2h rather than open.
 */
export async function nextPickupTime(from: Date): Promise<Date> {
  const [hoursData, status] = await Promise.all([
    getShopHoursRaw(),
    getShopStatusConfig(),
  ]);
  const orderDay = shopClock(from).date;
  const isOpenAt = (date: Date) => {
    const hours = storeHoursOn(date, orderDay, hoursData, status);
    if (!hours) return false;
    const { hour } = storeTimeOf(date);
    return hour >= hours.open && hour < hours.close;
  };
  const initialCandidate = roundUpTo15(
    new Date(from.getTime() + 2 * 60 * 60 * 1000)
  );

  // Fast path: order+2h already falls within business hours
  if (isOpenAt(initialCandidate)) return initialCandidate;

  // After-hours path: find the next time the store opens, then give a full
  // 2-hour window from that open time (e.g. opens 11 AM → ready at 1 PM).
  let candidate = initialCandidate;
  for (let i = 0; i < SEARCH_DAYS * 24 * 4; i++) {
    if (isOpenAt(candidate)) {
      const pickup = roundUpTo15(
        new Date(candidate.getTime() + 2 * 60 * 60 * 1000)
      );
      // The +2h window can itself cross closing time on a short operating
      // day (or past midnight) — only return it if it's still within hours.
      if (isOpenAt(pickup)) return pickup;
    }
    candidate = new Date(candidate.getTime() + 15 * 60 * 1000);
  }

  return candidate; // fallback — should never reach here
}
