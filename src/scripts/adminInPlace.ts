/**
 * A button pressed several times in a row, such as an arrow that moves a row:
 * `<form data-in-place>` posts with `fetch` and the page's `[data-live]` blocks
 * are redrawn from the answer, so the page neither reloads nor jumps. Without
 * JavaScript the form posts as usual.
 */
import { NOT_SAVED, swapLive } from './adminAutoSave';
import { showToast } from './adminToast';

interface Options {
  /** Where to go when the answer is not the page expected (signed out). */
  go?: (url: string) => void;
}

export function init(
  doc: Document = document,
  { go = (url) => window.location.assign(url) }: Options = {}
): () => void {
  // One at a time: the list is saved whole, so two at once would drop one
  let queue: Promise<unknown> = Promise.resolve();

  const save = async (url: string, body: FormData) => {
    try {
      const res = await fetch(url, { method: 'POST', body });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const html = await res.text();
      // The page that came back says so itself when the change was refused
      const refused = new DOMParser()
        .parseFromString(html, 'text/html')
        .querySelector('[data-flash="danger"]')
        ?.textContent?.trim();
      if (!swapLive(html, doc)) go(res.url);
      else if (refused) showToast({ message: refused }, doc);
    } catch (err) {
      console.error('[admin] Not saved in place:', err);
      showToast({ message: NOT_SAVED }, doc);
    }
  };

  const onSubmit = (event: Event) => {
    const form = (event.target as Element).closest<HTMLFormElement>(
      'form[data-in-place]'
    );
    if (!form) return;
    event.preventDefault();
    if (form.querySelector('[aria-disabled="true"]')) return;
    // `form.action` would be the field named "action"
    const url = form.getAttribute('action')!;
    const body = new FormData(form);
    queue = queue.then(() => save(url, body));
  };
  doc.addEventListener('submit', onSubmit);
  return () => doc.removeEventListener('submit', onSubmit);
}
