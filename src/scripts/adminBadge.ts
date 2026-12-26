/**
 * The number on the Orders tab (bottom bar on a phone, top bar on a desktop).
 * Filled after the page loads and again when an order leaves a list. No number
 * is shown when there is nothing waiting or it cannot be counted.
 */
export const ORDERS_CHANGED = 'admin:orders-changed';

/** Wires the badges, returns a teardown. A no-op if the page has none. */
export function init(doc: Document = document): () => void {
  const badges = [...doc.querySelectorAll<HTMLElement>('[data-orders-badge]')];
  if (badges.length === 0) return () => {};

  const show = (count: number) => {
    for (const badge of badges) {
      badge.hidden = count < 1;
      const text = badge.querySelector('[data-count]');
      if (text) text.textContent = String(count);
    }
  };

  const refresh = async () => {
    try {
      const res = await fetch('/api/admin/order-count', {
        headers: { Accept: 'application/json' },
      });
      const body = (await res.json()) as { ok?: boolean; count?: number };
      show(res.ok && body.ok ? (body.count ?? 0) : 0);
    } catch {
      show(0);
    }
  };

  const onChange = () => void refresh();
  doc.addEventListener(ORDERS_CHANGED, onChange);
  void refresh();
  return () => doc.removeEventListener(ORDERS_CHANGED, onChange);
}
