/**
 * The admin section tabs on a narrow screen (src/components/admin/SectionNav.astro):
 * scrolls the current page's tab into view and marks which edge has more tabs
 * behind it, so the component can fade that edge.
 */
export function init(doc: Document = document): () => void {
  const row = doc.querySelector<HTMLElement>('[data-section-tabs]');
  if (!row) return () => {};

  const markEdges = () => {
    // A pixel of slack: scroll positions are fractional on zoomed screens.
    const hidden = row.scrollWidth - row.clientWidth - row.scrollLeft;
    row.toggleAttribute('data-more-start', row.scrollLeft > 1);
    row.toggleAttribute('data-more-end', hidden > 1);
  };

  // Centre the current tab. Only the row moves; `scrollIntoView` could move the
  // page as well.
  const showCurrent = () => {
    const current = row.querySelector<HTMLElement>('[aria-current="page"]');
    if (current) {
      const tab = current.getBoundingClientRect();
      const box = row.getBoundingClientRect();
      row.scrollLeft += tab.left + tab.width / 2 - (box.left + box.width / 2);
    }
    markEdges();
  };

  showCurrent();
  row.addEventListener('scroll', markEdges, { passive: true });
  const win = doc.defaultView;
  win?.addEventListener('resize', showCurrent);
  return () => {
    row.removeEventListener('scroll', markEdges);
    win?.removeEventListener('resize', showCurrent);
  };
}
