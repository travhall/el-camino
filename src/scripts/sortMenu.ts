/**
 * The Sort menu over the News and shop grids (SortMenu.astro). It says what was
 * picked with a `sortpick` event; each page decides what that does.
 */

export type SortPick = { id: string; value: string };

const roots = () =>
  Array.from(document.querySelectorAll<HTMLElement>('[data-sort-menu]'));

const buttonOf = (root: HTMLElement) =>
  root.querySelector<HTMLButtonElement>('.sort-menu-button')!;

const listOf = (root: HTMLElement) =>
  root.querySelector<HTMLElement>('.sort-menu-list')!;

const optionsOf = (root: HTMLElement) =>
  Array.from(root.querySelectorAll<HTMLButtonElement>('[data-sort-value]'));

const chosenOf = (root: HTMLElement) =>
  optionsOf(root).find((o) => o.getAttribute('aria-pressed') === 'true');

function setOpen(root: HTMLElement, open: boolean): void {
  listOf(root).hidden = !open;
  buttonOf(root).setAttribute('aria-expanded', String(open));
}

function draw(root: HTMLElement, value: string): void {
  optionsOf(root).forEach((option) => {
    const chosen = option.dataset.sortValue === value;
    option.setAttribute('aria-pressed', String(chosen));
    if (!chosen) return;
    const current = root.querySelector('[data-sort-current]');
    if (current) current.textContent = option.textContent?.trim() ?? '';
  });
}

/** Draws a choice made elsewhere (the phone's sheet, the back button). */
export function showSort(id: string, value: string): void {
  roots()
    .filter((root) => root.dataset.sortMenu === id)
    .forEach((root) => draw(root, value));
}

function handleClick(event: Event): void {
  const target = event.target as HTMLElement;
  const root = target.closest<HTMLElement>('[data-sort-menu]');
  roots()
    .filter((other) => other !== root)
    .forEach((other) => setOpen(other, false));
  if (!root) return;

  const option = target.closest<HTMLButtonElement>('[data-sort-value]');
  if (!option) {
    if (target.closest('.sort-menu-button')) {
      setOpen(root, !!listOf(root).hidden);
    }
    return;
  }

  const value = option.dataset.sortValue!;
  const changed = option !== chosenOf(root);
  setOpen(root, false);
  buttonOf(root).focus();
  if (!changed) return;
  draw(root, value);
  root.dispatchEvent(
    new CustomEvent<SortPick>('sortpick', {
      bubbles: true,
      detail: { id: root.dataset.sortMenu!, value },
    })
  );
}

function handleKey(event: KeyboardEvent): void {
  const root = (event.target as HTMLElement).closest?.<HTMLElement>(
    '[data-sort-menu]'
  );
  if (!root) return;

  if (event.key === 'Escape' && !listOf(root).hidden) {
    event.preventDefault();
    setOpen(root, false);
    buttonOf(root).focus();
    return;
  }

  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
  event.preventDefault();
  const options = optionsOf(root);
  if (listOf(root).hidden) {
    setOpen(root, true);
    (chosenOf(root) ?? options[0])?.focus();
    return;
  }
  const step = event.key === 'ArrowDown' ? 1 : -1;
  const at = options.indexOf(document.activeElement as HTMLButtonElement);
  const next = at < 0 ? 0 : (at + step + options.length) % options.length;
  options[next]?.focus();
}

/** Safari does not focus a clicked button, so only a move elsewhere closes. */
function handleFocusOut(event: FocusEvent): void {
  const root = (event.target as HTMLElement).closest?.<HTMLElement>(
    '[data-sort-menu]'
  );
  const next = event.relatedTarget as Node | null;
  if (root && next && !root.contains(next)) setOpen(root, false);
}

let initialized = false;

// Listens on the document, so a swapped-in page needs no re-binding.
export function init(): void {
  if (initialized) return;
  initialized = true;

  document.addEventListener('click', handleClick);
  document.addEventListener('keydown', handleKey);
  document.addEventListener('focusout', handleFocusOut);
}
