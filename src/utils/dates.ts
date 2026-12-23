// src/utils/dates.ts
import { SHOP_TIMEZONE } from '@/lib/openStatus';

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
