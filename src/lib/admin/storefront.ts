/**
 * Small pure helpers for the Storefront pages (plan 248): holiday dates, the
 * hours check and the banner's "is it actually showing" state. No server
 * imports, so the page, the browser scripts and the unit tests all use the same
 * code (a rule written twice, once on each side of the wire, drifts).
 */

export const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

// Days per month for a date that repeats every year: February keeps its 29th,
// so "Feb 29" can be chosen (it simply does not occur in common years).
const DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** "11:00" → "11am" | "19:00" → "7pm" | "13:30" → "1:30pm" */
export function formatTime(hhmm: string): string {
  if (!hhmm) return '';
  const [h, m] = hhmm.split(':').map(Number);
  const period = h >= 12 ? 'pm' : 'am';
  const hour = h % 12 || 12;
  return m > 0
    ? `${hour}:${String(m).padStart(2, '0')}${period}`
    : `${hour}${period}`;
}

/** The line under a day's name on the Hours page. */
export function dayHoursLabel(
  isOpen: boolean,
  open: string,
  close: string
): string {
  if (!isOpen || !open || !close) return 'Closed';
  return `${formatTime(open)} to ${formatTime(close)}`;
}

/** How many days a recurring holiday may pick in this month (1 to 12). */
export function daysInMonth(month: number): number {
  return DAYS[month - 1] ?? 0;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** (12, 25) to "12-25", the form the server stores. Null if it is not a date. */
export function toMonthDay(month: number, day: number): string | null {
  if (!Number.isInteger(month) || !Number.isInteger(day)) return null;
  if (month < 1 || month > 12) return null;
  if (day < 1 || day > daysInMonth(month)) return null;
  return `${pad(month)}-${pad(day)}`;
}

export function parseMonthDay(
  mmdd: string
): { month: number; day: number } | null {
  const match = /^(\d{2})-(\d{2})$/.exec(mmdd);
  if (!match) return null;
  const month = Number(match[1]);
  const day = Number(match[2]);
  return toMonthDay(month, day) ? { month, day } : null;
}

/** "12-25" to "December 25", "2026-12-02" to "December 2". */
export function monthDayLabel(value: string): string {
  const mmdd = value.length > 5 ? value.slice(5) : value;
  const parsed = parseMonthDay(mmdd);
  return parsed ? `${MONTHS[parsed.month - 1]} ${parsed.day}` : value;
}

// ── Holidays ──────────────────────────────────────────────────────────────────

interface HolidayLike {
  date?: string; // "YYYY-MM-DD", one time
  recurring?: string; // "MM-DD", every year
}

/**
 * The next day this holiday falls on, today included, as "YYYY-MM-DD"; null for
 * a one-time holiday already behind us (or an entry with neither date).
 */
export function nextOccurrence(
  holiday: HolidayLike,
  today: string
): string | null {
  if (holiday.date) return holiday.date >= today ? holiday.date : null;
  if (!holiday.recurring || !parseMonthDay(holiday.recurring)) return null;
  const year = Number(today.slice(0, 4));
  const thisYear = `${year}-${holiday.recurring}`;
  return thisYear >= today ? thisYear : `${year + 1}-${holiday.recurring}`;
}

/**
 * Upcoming holidays soonest first (with the day each next falls on), and past
 * one-time holidays most recent first, which can be tucked away.
 */
export function groupHolidays<T extends HolidayLike>(
  holidays: T[],
  today: string
): { upcoming: (T & { next: string })[]; past: T[] } {
  const upcoming: (T & { next: string })[] = [];
  const past: T[] = [];
  for (const holiday of holidays) {
    const next = nextOccurrence(holiday, today);
    if (next) upcoming.push({ ...holiday, next });
    else past.push(holiday);
  }
  upcoming.sort((a, b) => a.next.localeCompare(b.next));
  past.sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
  return { upcoming, past };
}

// ── Hours ─────────────────────────────────────────────────────────────────────

interface HoursLike {
  day: string;
  isOpen: boolean;
  open: string;
  close: string;
}

/** Days that are open but close at or before they open ("HH:MM" compares as text). */
export function closeBeforeOpen(entries: HoursLike[]): string[] {
  return entries
    .filter((e) => e.isOpen && e.open && e.close && e.close <= e.open)
    .map((e) => e.day);
}

// ── Banner ────────────────────────────────────────────────────────────────────

export interface BannerInput {
  text: string;
  active: boolean;
  expiresAt: string | null;
}

export const EMPTY_BANNER_MESSAGE =
  'Write a message, or switch off "Show on the site".';

/** Why this banner cannot be saved, or null if it can. */
export function bannerError(
  banner: Pick<BannerInput, 'text' | 'active'>
): string | null {
  return banner.active && !banner.text.trim() ? EMPTY_BANNER_MESSAGE : null;
}

export interface BannerStatus {
  state: 'live' | 'expired' | 'off';
  /** One line for the banner page: "Live now", "Not showing: switched off". */
  label: string;
}

/**
 * Whether the banner is really on the site today. `today` is "YYYY-MM-DD" in
 * store time; the banner stops on its expiry date (the same rule the public
 * site uses).
 */
export function bannerStatus(banner: BannerInput, today: string): BannerStatus {
  const text = banner.text.trim();
  if (!banner.active) {
    return { state: 'off', label: 'Not showing: switched off' };
  }
  if (!text) {
    return { state: 'off', label: 'Not showing: there is no message' };
  }
  if (banner.expiresAt && today >= banner.expiresAt) {
    return {
      state: 'expired',
      label: `Not showing: expired on ${monthDayLabel(banner.expiresAt)}`,
    };
  }
  return {
    state: 'live',
    label: banner.expiresAt
      ? `Live now, stops showing on ${monthDayLabel(banner.expiresAt)}`
      : 'Live now',
  };
}

// ── Closure notices ───────────────────────────────────────────────────────────

/** "Friday, January 1" for a date, "December 25" for a yearly one. */
export function noticeDay(value: string): string {
  if (value.length <= 5) return monthDayLabel(value);
  const weekday = new Date(`${value}T12:00:00Z`).toLocaleDateString('en-US', {
    weekday: 'long',
    timeZone: 'UTC',
  });
  return `${weekday}, ${monthDayLabel(value)}`;
}

/** The words a holiday or short day starts with; the owner can change them. */
export function holidayNotice(holiday: {
  label: string;
  /** "YYYY-MM-DD" or "MM-DD". */
  when: string;
  open?: string;
  close?: string;
}): string {
  const { label, when, open, close } = holiday;
  const day = noticeDay(when);
  return open && close
    ? `Short hours ${day} (${label}): ${formatTime(open)} to ${formatTime(close)}.`
    : `We’re closed ${day} (${label}).`;
}

/** What the Shop page, Today and the banner page say while a notice shows. */
export function noticeSays(notice: { text: string; last?: string }): string {
  const until = notice.last ? ` through ${monthDayLabel(notice.last)}` : '';
  return `Closure notice showing${until}: “${notice.text}”`;
}
