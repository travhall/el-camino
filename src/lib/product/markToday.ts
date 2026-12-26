/**
 * Mark the line that holds today, in a list of `data-days="Monday Tuesday"`
 * items. Done in the browser because product pages are cached and can be served
 * on a later day; "today" is the day at the shop.
 */
export function markToday(root: ParentNode, now: Date = new Date()): void {
  const today = new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    timeZone: 'America/Chicago',
  }).format(now);
  root.querySelectorAll<HTMLElement>('[data-days]').forEach((line) => {
    if (line.dataset.days?.split(' ').includes(today)) {
      line.setAttribute('aria-current', 'date');
    } else line.removeAttribute('aria-current');
  });
}
