// The "Size Guide" button on apparel product pages (SizeGuide.astro).
//
// This is a hoisted module, not an inline script: after a client-side
// navigation the CSP blocks re-created inline scripts, and the button did
// nothing (plan 235). A module runs once per document, so the click is handled
// on `document`, which outlives every page swapped in under it.

function toggle(event: Event): void {
  const button = (event.target as Element | null)?.closest?.(
    '[data-size-guide]'
  );
  if (!button) return;
  const panel = document.getElementById(
    button.getAttribute('aria-controls') ?? ''
  );
  if (!panel) return;
  panel.hidden = !panel.hidden;
  button.setAttribute('aria-expanded', String(!panel.hidden));
}

// Adding the same listener twice is a no-op, so every page may call this
export function init(): void {
  document.addEventListener('click', toggle);
}
