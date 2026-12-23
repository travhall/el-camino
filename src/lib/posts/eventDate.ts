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

/** True from midnight at the shop after the event's day. */
export function hasPassed(date: string, now: Date = new Date()): boolean {
  return date < shopClock(now).date;
}
