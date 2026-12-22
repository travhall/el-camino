/**
 * The Posts list hides new posts nothing was saved for. One this phone still
 * holds unsent text for (autosave.ts) is shown, or there is no way back to it.
 */
export function init(storage: () => Storage = () => window.localStorage): void {
  for (const row of document.querySelectorAll<HTMLElement>('[data-blank]')) {
    try {
      if (!storage().getItem(`post-draft:${row.dataset.blank}`)) continue;
    } catch {
      return; // Storage is closed, so nothing was kept either.
    }
    row.hidden = false;
    row.closest('ul')!.hidden = false;
    // Only posts are ever blank, and theirs is the first such notice.
    document.querySelector('[data-no-posts]')?.setAttribute('hidden', '');
  }
}
