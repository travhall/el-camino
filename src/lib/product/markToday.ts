/**
 * Mark today's row in a list of `data-day="Monday"` items. Done in the browser
 * because product pages are cached and can be served on a later day.
 */
export function markToday(root: ParentNode, now: Date = new Date()): void {
  const today = new Intl.DateTimeFormat('en-US', { weekday: 'long' }).format(
    now
  );
  root.querySelectorAll<HTMLElement>('[data-day]').forEach((row) => {
    if (row.dataset.day === today) row.setAttribute('aria-current', 'date');
    else row.removeAttribute('aria-current');
  });
}
