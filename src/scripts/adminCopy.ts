/**
 * Click-to-copy for the admin (plan 246): any `<button class="copy-btn"
 * data-copy="...">` copies its `data-copy` (or its text), flashes "Copied!", and
 * says so to a screen reader through `#copy-status` (a polite live region the
 * page renders once). Shared by the order lists and Back in Stock, which each
 * had their own copy of this.
 */

export const COPY_FEEDBACK_MS = 1500;
const COPIED_CLASS = 'text-(--status-success-strong)';

export function init(doc: Document = document): () => void {
  const win = doc.defaultView;
  const timers: ReturnType<typeof setTimeout>[] = [];

  const announce = (message: string) => {
    const region = doc.getElementById('copy-status');
    if (!region) return;
    region.textContent = message;
    timers.push(
      setTimeout(() => {
        region.textContent = '';
      }, COPY_FEEDBACK_MS)
    );
  };

  const onClick = async (event: Event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const btn = target.closest<HTMLButtonElement>('.copy-btn');
    if (!btn) return;

    const text = btn.dataset.copy ?? btn.textContent?.trim() ?? '';
    try {
      await win?.navigator.clipboard.writeText(text);
    } catch {
      // No clipboard (an insecure page, a denied permission): say so rather
      // than claim it worked.
      announce('Could not copy');
      return;
    }

    // A button with a padded-out tap area draws its look on an inner label.
    const label = btn.querySelector<HTMLElement>('[data-copy-label]') ?? btn;
    const original = label.textContent;
    label.textContent = 'Copied!';
    label.classList.add(COPIED_CLASS);
    announce('Copied to clipboard');
    timers.push(
      setTimeout(() => {
        label.textContent = original;
        label.classList.remove(COPIED_CLASS);
      }, COPY_FEEDBACK_MS)
    );
  };

  doc.addEventListener('click', onClick);
  return () => {
    doc.removeEventListener('click', onClick);
    timers.forEach(clearTimeout);
  };
}
