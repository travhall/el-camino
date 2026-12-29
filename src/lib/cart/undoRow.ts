// The row left where a cart line was, with the time there is to take it back.
// Shared by the cart drawer and the cart page.

export const UNDO_MS = 6000;

/** The line just removed, and where it was. */
export interface Removed<T> {
  item: T;
  index: number;
  since: number;
}

/** `title` must already be escaped. */
export function undoRowHtml(title: string): string {
  return `
    <div data-undo-row role="status" class="relative flex h-11 gap-0.5">
      <span data-undo-timer aria-hidden="true" class="pointer-events-none absolute bottom-0 left-0 z-10 h-1 w-full bg-(--content-emphasis)"></span>
      <span class="flex min-w-0 flex-1 items-center px-3 text-sm text-(--content-meta) bg-(--surface-secondary)"><span class="truncate">Removed ${title}</span></span>
      <button type="button" class="w-21 rounded-sm bg-(--surface-secondary) font-bold text-(--content-body) cursor-pointer hover:bg-(--surface-tertiary) outline-0 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-(--ui-button-ring)" data-action="undo">Undo</button>
    </div>`;
}

/** The strip runs down the time left. A redraw makes a new one, so it is set to
 *  where the old one had got to. */
export function runUndoTimer(list: HTMLElement, since: number): void {
  const strip = list.querySelector<HTMLElement>('[data-undo-timer]');
  const run = strip?.animate?.([{ width: '100%' }, { width: '0%' }], {
    duration: UNDO_MS,
    fill: 'forwards',
  });
  if (run) run.currentTime = Date.now() - since;
}
