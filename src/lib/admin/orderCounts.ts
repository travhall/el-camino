/**
 * The last order counts seen, kept in a cookie so the server can draw the
 * numbers into the next page: filled only after load, they blinked on every
 * one. The browser writes it, so it holds nothing but three small numbers.
 */
export const COUNTS_COOKIE = 'admin-orders';

export interface OrderCounts {
  count: number;
  shipping: number;
  pickup: number;
}

export function formatCounts({ count, shipping, pickup }: OrderCounts): string {
  return `${count}.${shipping}.${pickup}`;
}

/** Anything else in the cookie means no numbers. */
export function parseCounts(value: string | undefined): OrderCounts | null {
  const found = /^(\d{1,4})\.(\d{1,4})\.(\d{1,4})$/.exec(value ?? '');
  if (!found) return null;
  const [, count, shipping, pickup] = found.map(Number);
  return { count, shipping, pickup };
}
