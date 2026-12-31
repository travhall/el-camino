/**
 * The number on the Orders tab (bottom bar on a phone, top bar on a desktop).
 * The server draws the last number seen; it is brought up to date after the
 * page loads and again when an order leaves a list. No number is shown when
 * there is nothing waiting or it cannot be counted.
 */
import { COUNTS_COOKIE, formatCounts } from '@/lib/admin/orderCounts';

export const ORDERS_CHANGED = 'admin:orders-changed';

/** Wires the badges, returns a teardown. A no-op if the page has none. */
export function init(doc: Document = document): () => void {
  const badges = [...doc.querySelectorAll<HTMLElement>('[data-orders-badge]')];
  if (badges.length === 0) return () => {};

  type Counts = { count?: number; shipping?: number; pickup?: number };
  const show = (counts: Counts) => {
    for (const badge of badges) {
      const of = badge.dataset.ordersBadge as 'shipping' | 'pickup' | '';
      const count = counts[of || 'count'] ?? 0;
      badge.hidden = count < 1;
      const text = badge.querySelector('[data-count]');
      if (text) text.textContent = String(count);
    }
  };

  // For the server to draw next time; forgotten if it cannot be counted.
  const remember = (counts: Counts | null) => {
    const value = counts
      ? formatCounts({
          count: counts.count ?? 0,
          shipping: counts.shipping ?? 0,
          pickup: counts.pickup ?? 0,
        })
      : '';
    const age = counts ? 60 * 60 * 24 * 7 : 0;
    doc.cookie = `${COUNTS_COOKIE}=${value}; path=/admin; max-age=${age}; samesite=lax`;
  };

  const refresh = async () => {
    try {
      const res = await fetch('/api/admin/order-count', {
        headers: { Accept: 'application/json' },
      });
      const body = (await res.json()) as Counts & { ok?: boolean };
      const counted = res.ok && body.ok === true;
      show(counted ? body : {});
      remember(counted ? body : null);
    } catch {
      // No answer, which is also what leaving the page looks like: what is
      // drawn stays.
    }
  };

  const onChange = () => void refresh();
  doc.addEventListener(ORDERS_CHANGED, onChange);
  void refresh();
  return () => doc.removeEventListener(ORDERS_CHANGED, onChange);
}
