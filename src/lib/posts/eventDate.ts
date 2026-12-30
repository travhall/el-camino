/**
 * An event's day and times, as the shop writes them down: `YYYY-MM-DD` and
 * `HH:MM` on the shop's own clock. Pure: the editor uses it too.
 */
import { shopClock } from '@/lib/openStatus';

/** Midnight UTC of a day, so that no time zone can move it to another. */
const utc = (date: string) => new Date(`${date}T00:00:00Z`);

/** A day that is on the calendar. */
export function isDate(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const day = utc(date);
  // February 30 is either refused or rolled over into March.
  return !Number.isNaN(day.getTime()) && day.toISOString().startsWith(date);
}

export const isTime = (time: string): boolean =>
  /^([01]\d|2[0-3]):[0-5]\d$/.test(time);

/** "Saturday, January 9, 2027" */
export function formatEventDate(date: string): string {
  return utc(date).toLocaleDateString('en-US', {
    timeZone: 'UTC',
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

// By hand: `Intl` puts its own kinds of space before "PM".
function clock(time: string): string {
  const [hour, minutes] = time.split(':');
  const h = Number(hour);
  return `${h % 12 || 12}:${minutes} ${h < 12 ? 'AM' : 'PM'}`;
}

/** "2:00 PM – 6:00 PM", "2:00 PM", or "" when no time was given. */
export function formatEventTime(start: string, end: string): string {
  return [start, end].filter(Boolean).map(clock).join(' – ');
}

const DAY = 24 * 60;
/** Outside these, a time or a length is more likely a slip than meant. */
const EARLIEST = 7 * 60;
const LONGEST = 10 * 60;

const minutesOf = (time: string) => {
  const [hour, minutes] = time.split(':');
  return Number(hour) * 60 + Number(minutes);
};
/** The same time in the other half of the day. */
const flip = (time: string) => {
  const [hour, minutes] = time.split(':');
  return `${String((Number(hour) + 12) % 24).padStart(2, '0')}:${minutes}`;
};
/** How long from start to end; an end before the start is the next day. */
const lengthOf = (start: string, end: string) =>
  (minutesOf(end) - minutesOf(start) + DAY) % DAY;

function looksWrong(start: string, end: string): boolean {
  if (minutesOf(start) < EARLIEST) return true;
  if (!end) return false;
  const length = lengthOf(start, end);
  const lateNight =
    minutesOf(end) > 0 &&
    minutesOf(end) < EARLIEST &&
    minutesOf(end) < minutesOf(start);
  return !length || length > LONGEST || lateNight;
}

function howLong(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return [
    hours && `${hours} ${hours === 1 ? 'hr' : 'hrs'}`,
    (rest || !hours) && `${rest} min`,
  ]
    .filter(Boolean)
    .join(' ');
}

export interface TimeReadback {
  /** The times in words, or "" when there is no start. */
  text: string;
  /** AM and PM may have been mixed up. */
  odd: boolean;
  /** The one change that would put it right, if there is one. */
  fix: { field: 'start' | 'end'; time: string; label: string } | null;
}

/** What the chosen times come to, said back so that a slip is seen. */
export function readTimes(start: string, end: string): TimeReadback {
  if (!start) return { text: '', odd: false, fix: null };
  let text = `Starts ${clock(start)}`;
  if (end) {
    const nextDay = minutesOf(end) < minutesOf(start) ? ' next day' : '';
    const length = howLong(lengthOf(start, end));
    text = `${clock(start)} to ${clock(end)}${nextDay} · ${length}`;
  }
  const odd = looksWrong(start, end);
  if (!odd) return { text, odd, fix: null };
  // The end first: it is the one most often left in the wrong half.
  const swaps = [
    ...(end ? [['end', flip(end), start, flip(end)] as const] : []),
    ['start', flip(start), flip(start), end] as const,
  ];
  const swap = swaps.find(([, , from, to]) => !looksWrong(from, to));
  const fix = swap
    ? { field: swap[0], time: swap[1], label: `Use ${clock(swap[1])}` }
    : null;
  return { text, odd, fix };
}

/** True from midnight at the shop after the event's day. */
export function hasPassed(date: string, now: Date = new Date()): boolean {
  return date < shopClock(now).date;
}
