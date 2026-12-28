// src/utils/dates.ts
import { SHOP_TIMEZONE } from '@/lib/openStatus';

const inShop = (dateString: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('en-US', {
    timeZone: SHOP_TIMEZONE,
    ...options,
  }).format(new Date(dateString));

/** 12.22.26, for a News grid card. */
export function formatDateNumeric(dateString: string): string {
  return inShop(dateString, {
    year: '2-digit',
    month: '2-digit',
    day: '2-digit',
  }).replaceAll('/', '.');
}

/** The big day and "Dec 2026" under it, for a News list row. */
export function dayAndMonth(dateString: string): {
  day: string;
  month: string;
} {
  return {
    day: inShop(dateString, { day: 'numeric' }),
    month: inShop(dateString, { month: 'short', year: 'numeric' }),
  };
}

/** The day in the shop: the server's clock is UTC, a day ahead by evening. */
export function formatDate(dateString: string): string {
  const date = new Date(dateString);
  return new Intl.DateTimeFormat('en-US', {
    timeZone: SHOP_TIMEZONE,
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(date);
}
