// src/lib/openStatus.ts
// Pure open/closed helpers for the status badge. No server imports, so the
// browser scripts in OpenStatusBadge.astro and the Shop page can use them
// (shopHours.ts pulls in Blobs).
//
// Everything is evaluated on the SHOP's clock (America/Chicago), never the
// visitor's: someone in Pacific time planning a trip to Eau Claire has to see
// whether the shop is open there, not at their own wall clock.

import { formatTime } from '@/lib/admin/storefront';

export const SHOP_TIMEZONE = 'America/Chicago';

/** The open/closed chip, read by the badge and the style guide. */
export const STATUS_CHIP = 'font-bold px-2.5 py-1 text-nowrap';

// The same two as the flags on photos: green for good news, Black Pearl for "not
// right now". Red is for something gone wrong, and a closed shop is not.
export const STATUS_CHIP_TONES = {
  open: ['bg-elco-fig-leaf-600', 'text-elco-beeswax-100'],
  closed: ['bg-elco-black-pearl-600', 'text-elco-beeswax-100'],
};

export interface HoursRow {
  day: string;
  isOpen: boolean;
  /** Display form, e.g. "11am - 7pm" or "11:30am - 6pm" */
  hours: string;
}

export interface HoursRange {
  openMins: number;
  closeMins: number;
  openLabel: string;
  closeLabel: string;
}

/** What time it is at the shop, as plain fields. */
export interface ShopClock {
  /** "Tuesday" */
  weekday: string;
  /** Minutes since midnight at the shop. */
  minutes: number;
  /** "YYYY-MM-DD" at the shop. */
  date: string;
  /** "MM-DD" at the shop (recurring holidays). */
  monthDay: string;
}

/** A holiday: closed all day, or a short day when it has `open` and `close`. */
export interface HolidayHours {
  label?: string;
  /** "YYYY-MM-DD", one time. */
  date?: string;
  /** "MM-DD", every year. */
  recurring?: string;
  /** "HH:MM" 24h; both set on a short day. */
  open?: string;
  close?: string;
  /** Words to show across the site around this day. */
  notice?: string;
}

/** The holiday on "YYYY-MM-DD". A one-time entry beats a yearly one. */
export function holidayOn<T extends HolidayHours>(
  holidays: T[],
  date: string
): T | null {
  return (
    holidays.find((h) => h.date === date) ??
    holidays.find((h) => h.recurring === date.slice(5)) ??
    null
  );
}

/** The week's row for one date, with that date's holiday applied. */
function rowFor(
  rows: HoursRow[],
  holidays: HolidayHours[],
  weekday: string,
  date: string
): HoursRow | undefined {
  const holiday = holidayOn(holidays, date);
  if (!holiday) return rows.find((r) => r.day === weekday);
  const short = !!holiday.open && !!holiday.close;
  return {
    day: weekday,
    isOpen: short,
    hours: short
      ? `${formatTime(holiday.open!)} - ${formatTime(holiday.close!)}`
      : 'Closed',
  };
}

/** The week with today's row swapped for what today's holiday says. */
export function scheduleToday(
  rows: HoursRow[],
  holidays: HolidayHours[],
  now: Date
): HoursRow[] {
  const { weekday, date } = shopClock(now);
  const today = rowFor(rows, holidays, weekday, date);
  return rows.map((row) => (row.day === weekday ? (today ?? row) : row));
}

/**
 * What today's row of the week should read when a holiday or a forced close or
 * open changes it, else null.
 */
export function todaysHours(
  status: {
    mode: 'auto' | 'open' | 'closed';
    until?: string;
    holidays: HolidayHours[];
  },
  today: string
): string | null {
  if (status.mode !== 'auto' && (!status.until || status.until >= today)) {
    return status.mode === 'closed' ? 'Closed' : 'Open';
  }
  const holiday = holidayOn(status.holidays, today);
  if (!holiday) return null;
  return holiday.open && holiday.close
    ? `${formatTime(holiday.open)} - ${formatTime(holiday.close)}`
    : 'Closed';
}

/** "YYYY-MM-DD", `days` after `date`. */
function addDays(date: string, days: number): string {
  const day = new Date(`${date}T12:00:00Z`);
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
}

const RANGE = /(\d+)(?::(\d+))?(am|pm)\s*-\s*(\d+)(?::(\d+))?(am|pm)/i;

const WEEKDAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

/** The shop's weekday, minutes and date at the instant `now`. */
export function shopClock(
  now: Date,
  timeZone: string = SHOP_TIMEZONE
): ShopClock {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'long',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const month = get('month');
  const day = get('day');
  return {
    weekday: get('weekday'),
    minutes: Number(get('hour')) * 60 + Number(get('minute')),
    date: `${get('year')}-${month}-${day}`,
    monthDay: `${month}-${day}`,
  };
}

function toMinutes(hour: number, min: number, period: string): number {
  let h = hour % 12;
  if (period.toLowerCase() === 'pm') h += 12;
  return h * 60 + min;
}

function label(hour: string, min: string | undefined, period: string): string {
  return `${hour}${min && Number(min) > 0 ? `:${min}` : ''}${period.toLowerCase()}`;
}

/** "11am - 7pm" or "11:30am - 6pm" -> minutes since midnight plus short labels. */
export function parseRange(text: string): HoursRange | null {
  const m = text.match(RANGE);
  if (!m) return null;
  return {
    openMins: toMinutes(Number(m[1]), Number(m[2] ?? 0), m[3]),
    closeMins: toMinutes(Number(m[4]), Number(m[5] ?? 0), m[6]),
    openLabel: label(m[1], m[2], m[3]),
    closeLabel: label(m[4], m[5], m[6]),
  };
}

/** Is the shop open at `now` by the regular schedule (no overrides)? */
export function isOpenBySchedule(rows: HoursRow[], now: Date): boolean {
  const clock = shopClock(now);
  const today = rows.find((r) => r.day === clock.weekday);
  if (!today?.isOpen) return false;
  const range = parseRange(today.hours);
  if (!range) return false;
  return clock.minutes >= range.openMins && clock.minutes < range.closeMins;
}

/** Closing time today ("7pm") when open by the schedule, else null. */
export function closesAt(rows: HoursRow[], now: Date): string | null {
  if (!isOpenBySchedule(rows, now)) return null;
  const clock = shopClock(now);
  const today = rows.find((r) => r.day === clock.weekday);
  return today ? (parseRange(today.hours)?.closeLabel ?? null) : null;
}

/**
 * When does the shop next open? "11am" later today, "tomorrow 11am", or
 * "Wed 11am". Null when no open day parses within the next week.
 */
export function nextOpening(
  rows: HoursRow[],
  now: Date,
  holidays: HolidayHours[] = []
): string | null {
  const clock = shopClock(now);
  const todayIndex = WEEKDAYS.indexOf(
    clock.weekday as (typeof WEEKDAYS)[number]
  );
  if (todayIndex < 0) return null;
  for (let offset = 0; offset <= 7; offset++) {
    const dayName = WEEKDAYS[(todayIndex + offset) % 7];
    const row = rowFor(rows, holidays, dayName, addDays(clock.date, offset));
    if (!row?.isOpen) continue;
    const range = parseRange(row.hours);
    if (!range) continue;
    if (offset === 0) {
      if (range.openMins > clock.minutes) return range.openLabel;
      continue;
    }
    if (offset === 1) return `tomorrow ${range.openLabel}`;
    return `${dayName.slice(0, 3)} ${range.openLabel}`;
  }
  return null;
}

/** How long before a holiday its notice starts to show. */
export const NOTICE_DAYS = 3;

export interface ClosureNotice {
  text: string;
  /** "YYYY-MM-DD", the last day it shows; none for a close with no end date. */
  last?: string;
}

/**
 * The words a closure puts across the site today, in place of the banner: from
 * "Close for today" (or a forced close), else from a holiday from NOTICE_DAYS
 * before it until the day itself. It has no switch of its own: it goes when the
 * closure does.
 */
export function closureNotice(
  status: {
    mode: 'auto' | 'open' | 'closed';
    until?: string;
    notice?: string;
    holidays: HolidayHours[];
  },
  today: string
): ClosureNotice | null {
  const forced =
    status.mode !== 'auto' && (!status.until || status.until >= today);
  if (forced && status.mode === 'closed' && status.notice) {
    return { text: status.notice, last: status.until };
  }
  // Forced open: today's holiday is not being kept, so it is not announced
  for (let ahead = forced ? 1 : 0; ahead <= NOTICE_DAYS; ahead++) {
    const date = addDays(today, ahead);
    const text = holidayOn(status.holidays, date)?.notice;
    if (text) return { text, last: date };
  }
  return null;
}
