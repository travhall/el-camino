// src/lib/product/stickyColumn.ts
//
// Keeps the product info beside the photos while they scroll. A column shorter
// than the window sticks under the header; a taller one scrolls with the page
// until its bottom is in view, then holds, so every control stays reachable
// without a second scrollbar. CSS alone can't express the second case.

/** Matches Tailwind's `md`, where the page becomes two columns. */
const TWO_COLUMNS = '(min-width: 768px)';

/**
 * Set `el`'s sticky offset, and keep it right as the window or the column
 * changes height. Returns a cleanup.
 */
export function stickColumn(
  el: HTMLElement,
  headerHeight: () => number
): () => void {
  const update = () => {
    el.style.top = window.matchMedia(TWO_COLUMNS).matches
      ? `${Math.min(headerHeight(), window.innerHeight - el.offsetHeight)}px`
      : '';
  };

  window.addEventListener('resize', update);
  // Opening the size guide or a "Before you buy" row changes the height
  const observer =
    typeof ResizeObserver === 'function' ? new ResizeObserver(update) : null;
  observer?.observe(el);
  update();

  return () => {
    window.removeEventListener('resize', update);
    observer?.disconnect();
  };
}
