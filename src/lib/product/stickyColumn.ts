// src/lib/product/stickyColumn.ts
//
// Keeps the product info and the photos beside each other: the page uses it on
// both columns, and only the shorter one has room to move. A column shorter
// than the window sticks under the header. A taller one moves with the page
// until its top or bottom is in view, then holds, so every control stays
// reachable without a second scrollbar. It never jumps when its content grows
// (a row opening in place), which a fixed offset would. CSS alone can't do
// either.

/** Matches Tailwind's `md`, where the page becomes two columns. */
const TWO_COLUMNS = '(min-width: 768px)';

/**
 * Set `el`'s sticky offset, and keep it right as the page scrolls and the
 * window, the column or the header changes height. Returns a cleanup.
 */
export function stickColumn(
  el: HTMLElement,
  headerHeight: () => number,
  headerElement?: Element | null
): () => void {
  let top: number | null = null;
  let header = 0;
  let scrolled = window.scrollY;

  // The offset that shows the column's bottom edge
  const lowest = () => Math.min(header, window.innerHeight - el.offsetHeight);
  const apply = () => {
    el.style.top = top === null ? '' : `${top}px`;
  };

  const resize = () => {
    if (!window.matchMedia(TWO_COLUMNS).matches) {
      top = null;
    } else {
      const previous = header;
      header = headerHeight();
      if (top === null) top = lowest();
      // Held under the header: stay under it. Otherwise don't move.
      else if (top >= previous || top > header) top = header;
    }
    apply();
  };

  const scroll = () => {
    const delta = window.scrollY - scrolled;
    scrolled = window.scrollY;
    if (top === null || !delta) return;
    const low = lowest();
    if (delta < 0) top = Math.min(top - delta, header);
    // Content that shrank left it higher than it needs to be: bring it down
    else if (top < low) top = Math.min(top + delta, low);
    else top = Math.max(top - delta, low);
    apply();
  };

  window.addEventListener('resize', resize);
  window.addEventListener('scroll', scroll, { passive: true });
  // Opening the size guide or a "Before you buy" row changes the height
  const observer =
    typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : null;
  observer?.observe(el);
  // The header grows and shrinks on its own (a banner, the breakpoint swap)
  if (headerElement) observer?.observe(headerElement);
  resize();

  return () => {
    window.removeEventListener('resize', resize);
    window.removeEventListener('scroll', scroll);
    observer?.disconnect();
  };
}
