/**
 * A form whose only control is a switch saves when it is flipped, in place: the
 * post runs with `fetch`, and the `[data-live]` blocks of the page it answers
 * with replace the ones on screen. What that page would have flashed is shown as
 * a toast, so nothing moves. Without JavaScript the Save button stays and posts
 * as usual.
 *
 * A block that is replaced must rely only on listeners on the document.
 */
import { hasEdits } from './adminKeepEdits';
import { showToast } from './adminToast';

export const NOT_SAVED = 'Not saved. Check the connection and try again.';

interface Options {
  /** Where to go when the answer is not the page expected (signed out). */
  go?: (url: string) => void;
}

/** The Save button is only for a browser without this script. */
function hideSaves(doc: Document): void {
  doc
    .querySelectorAll<HTMLElement>('form[data-autosave] [data-autosave-button]')
    .forEach((button) => {
      button.hidden = true;
    });
}

/**
 * Put the fresh page's `[data-live]` blocks on screen; false when it has none to
 * match. A form holding something typed and not saved is carried over as it is.
 */
export function swapLive(html: string, doc: Document = document): boolean {
  const fresh = new DOMParser().parseFromString(html, 'text/html');
  const blocks = [...doc.querySelectorAll<HTMLElement>('[data-live]')];
  const next = blocks.map((block) =>
    fresh.querySelector<HTMLElement>(`[data-live="${block.dataset.live}"]`)
  );
  if (blocks.length === 0 || next.some((block) => !block)) return false;

  // Two forms can share a label, one of them hidden at this width
  const named = (label: string) => [
    ...doc.querySelectorAll<HTMLElement>(`[aria-label="${label}"]`),
  ];
  const focused = doc.activeElement?.getAttribute('aria-label');
  const nth = focused
    ? named(focused).indexOf(doc.activeElement as HTMLElement)
    : -1;
  blocks.forEach((block, i) => {
    const incoming = doc.importNode(next[i]!, true);
    const typed = block.querySelectorAll<HTMLFormElement>('form[data-keep]');
    typed.forEach((form) => {
      if (!hasEdits(doc, form)) return;
      incoming
        .querySelector(`form[data-keep="${form.dataset.keep}"]`)
        ?.replaceWith(form);
    });
    block.replaceWith(incoming);
  });
  hideSaves(doc);
  if (focused) {
    named(focused)[nth]?.focus({ preventScroll: true });
  }
  return true;
}

export function init(
  doc: Document = document,
  { go = (url) => window.location.assign(url) }: Options = {}
): () => void {
  hideSaves(doc);

  // One at a time, so a quick on and off reaches the server in that order
  let queue: Promise<unknown> = Promise.resolve();
  let waiting = 0;

  const save = async (form: HTMLFormElement, body: FormData) => {
    let res: Response;
    try {
      res = await fetch(form.getAttribute('action')!, { method: 'POST', body });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
    } catch (err) {
      console.error('[admin] Switch not saved:', err);
      form.reset();
      showToast({ message: NOT_SAVED }, doc);
      return;
    } finally {
      waiting -= 1;
    }
    // What the server now holds: a later flip that fails goes back to this
    form
      .querySelectorAll<HTMLInputElement>('input[type="checkbox"]')
      .forEach((box) => {
        box.defaultChecked = body.has(box.name);
      });
    // A later flip is on its way; its answer is the one to draw
    if (waiting > 0) return;

    const html = await res.text();
    const said = new DOMParser()
      .parseFromString(html, 'text/html')
      .querySelector('[data-flash]')
      ?.textContent?.replace(/\s+/g, ' ')
      .trim();
    if (!swapLive(html, doc)) {
      go(res.url);
      return;
    }
    if (said) showToast({ message: said }, doc);
  };

  const onChange = (event: Event) => {
    const form = (event.target as Element).closest<HTMLFormElement>(
      'form[data-autosave]'
    );
    if (!form) return;
    const body = new FormData(form);
    waiting += 1;
    // Caught here, or one failure would stop every later save
    queue = queue
      .then(() => save(form, body))
      .catch((err) => {
        console.error('[admin] Switch not drawn:', err);
        showToast({ message: NOT_SAVED }, doc);
      });
  };
  doc.addEventListener('change', onChange);
  return () => doc.removeEventListener('change', onChange);
}
