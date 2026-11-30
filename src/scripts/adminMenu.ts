/**
 * Mobile admin menu: one "Menu" button that shows or hides the nav list
 * (plan 244). A plain disclosure: no hover, no slide animation. It closes on
 * Escape (focus returns to the button) and on a click outside it. At `lg` and
 * up the list is always shown by CSS and the button is hidden, so this does
 * nothing visible there.
 */

export const MENU_TOGGLE_ID = 'admin-menu-toggle';
export const MENU_PANEL_ID = 'admin-menu';

/** Wires the menu, returns a teardown. A no-op if the markup is absent. */
export function init(doc: Document = document): () => void {
  const toggle = doc.getElementById(MENU_TOGGLE_ID);
  const panel = doc.getElementById(MENU_PANEL_ID);
  if (!toggle || !panel) return () => {};

  const isOpen = () => toggle.getAttribute('aria-expanded') === 'true';

  const setOpen = (open: boolean) => {
    toggle.setAttribute('aria-expanded', String(open));
    panel.classList.toggle('hidden', !open);
  };

  const onToggle = () => setOpen(!isOpen());

  const onKeydown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || !isOpen()) return;
    setOpen(false);
    toggle.focus();
  };

  const onDocumentClick = (event: MouseEvent) => {
    if (!isOpen()) return;
    const target = event.target as Node | null;
    if (target && (panel.contains(target) || toggle.contains(target))) return;
    setOpen(false);
  };

  toggle.addEventListener('click', onToggle);
  doc.addEventListener('keydown', onKeydown);
  doc.addEventListener('click', onDocumentClick);

  return () => {
    toggle.removeEventListener('click', onToggle);
    doc.removeEventListener('keydown', onKeydown);
    doc.removeEventListener('click', onDocumentClick);
  };
}
