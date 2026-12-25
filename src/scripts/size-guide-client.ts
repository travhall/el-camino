// The "Size Guide" link on apparel product pages (SizeGuide.astro).
//
// This is a hoisted module, not an inline script: after a client-side
// navigation the CSP blocks re-created inline scripts, and the button did
// nothing (plan 235). A module runs once per document, so the click is handled
// on `document`, which outlives every page swapped in under it.

function show(event: Event): void {
  const link = (event.target as Element | null)?.closest?.('[data-size-guide]');
  if (!link) return;
  const block = document.getElementById(
    link.getAttribute('aria-controls') ?? ''
  ) as HTMLDetailsElement | null;
  if (!block) return;
  block.open = true;
  block.scrollIntoView({ block: 'nearest' });
  block.querySelector('summary')?.focus({ preventScroll: true });
}

// Adding the same listener twice is a no-op, so every page may call this
export function init(): void {
  document.addEventListener('click', show);
}
