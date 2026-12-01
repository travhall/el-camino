// src/lib/openStatus.ts
// Pure open/closed helpers for the status badge. No imports, so the browser
// scripts in OpenStatusBadge.astro and the Shop page can use them
// (shopHours.ts pulls in Blobs).
//
// Everything is evaluated on the SHOP's clock (America/Chicago), never the
// visitor's: someone in Pacific time planning a trip to Eau Claire has to see
// whether the shop is open there, not at their own wall clock.

export const SHOP_TIMEZONE = 'America/Chicago';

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
export function nextOpening(rows: HoursRow[], now: Date): string | null {
  const clock = shopClock(now);
  const todayIndex = WEEKDAYS.indexOf(
    clock.weekday as (typeof WEEKDAYS)[number]
  );
  if (todayIndex < 0) return null;
  for (let offset = 0; offset <= 7; offset++) {
    const dayName = WEEKDAYS[(todayIndex + offset) % 7];
    const row = rows.find((r) => r.day === dayName);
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
