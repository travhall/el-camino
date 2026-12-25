/**
 * Remove with Undo, in place: the pattern "Discontinue" uses on Back in stock,
 * for lists whose Remove is a plain form (holidays, social profiles). Without
 * JavaScript the form posts and redirects as before.
 *
 *   <li data-undo-row="h1">
 *     <form data-undo-remove="Easter" data-undo-restore="restore-holiday">
 *
 * The route answers `{ ok, removed }` to `Accept: application/json`, and Undo
 * posts `removed` back with the restore action. The page stays true as rows come
 * and go through three attributes, each naming a selector:
 * `data-count-of`, `data-show-if-any` and `data-show-if-empty`; and
 * `<option data-taken-by="row id" data-label="Name">` is disabled while that row
 * is listed.
 *
 * Hoisted module, no inline script (see the CSP note in CLAUDE.md).
 */
import { showToast } from './adminToast';

interface Options {
  /** After the server has changed the list, for what only it can work out. */
  onSaved?: () => void;
}

function sync(doc: Document): void {
  const rows = (selector: string) =>
    doc.querySelectorAll(`${selector} [data-undo-row]`).length;
  doc.querySelectorAll<HTMLElement>('[data-count-of]').forEach((el) => {
    el.textContent = String(rows(el.dataset.countOf!));
  });
  doc.querySelectorAll<HTMLElement>('[data-show-if-any]').forEach((el) => {
    el.hidden = rows(el.dataset.showIfAny!) === 0;
  });
  doc.querySelectorAll<HTMLElement>('[data-show-if-empty]').forEach((el) => {
    el.hidden = rows(el.dataset.showIfEmpty!) > 0;
  });
  doc
    .querySelectorAll<HTMLOptionElement>('option[data-taken-by]')
    .forEach((option) => {
      const taken = !!doc.querySelector(
        `[data-undo-row="${option.dataset.takenBy}"]`
      );
      option.disabled = taken;
      option.textContent = `${option.dataset.label}${taken ? ' (added)' : ''}`;
    });
}

/** Posts to a route that answers JSON; anything else is a failure. */
async function post(url: string, body: FormData) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { Accept: 'application/json' },
    body,
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export function init(
  { onSaved }: Options = {},
  doc: Document = document
): () => void {
  const off: (() => void)[] = [];

  // These lists are saved whole, so two requests at once would drop one
  let queue: Promise<unknown> = Promise.resolve();
  const inTurn = (task: () => Promise<void>) => {
    queue = queue.then(task);
  };

  doc
    .querySelectorAll<HTMLFormElement>('form[data-undo-remove]')
    .forEach((form) => {
      const submit = (event: Event) => {
        event.preventDefault();
        const row = form.closest<HTMLElement>('[data-undo-row]');
        if (!row) return;
        const name = form.dataset.undoRemove!;
        // `form.action` would be the field named "action"
        const url = form.getAttribute('action')!;
        const body = new FormData(form);

        const place = doc.createComment('removed');
        row.replaceWith(place);
        sync(doc);
        const putBack = () => {
          place.replaceWith(row);
          sync(doc);
        };

        const restore = (removed: Record<string, unknown>) =>
          inTurn(async () => {
            const back = new FormData();
            back.set('action', form.dataset.undoRestore!);
            for (const [field, value] of Object.entries(removed)) {
              back.set(field, String(value));
            }
            try {
              await post(url, back);
              putBack();
              onSaved?.();
            } catch (err) {
              console.error('[admin] Undo failed:', err);
              showToast({
                message: `Could not put ${name} back. Reload the page to check.`,
              });
            }
          });

        inTurn(async () => {
          try {
            const { removed } = await post(url, body);
            showToast({
              message: `Removed ${name}`,
              actionLabel: 'Undo',
              onAction: () => restore(removed),
            });
            onSaved?.();
          } catch (err) {
            console.error('[admin] Remove failed:', err);
            putBack();
            showToast({ message: `Could not remove ${name}. Try again.` });
          }
        });
      };
      form.addEventListener('submit', submit);
      off.push(() => form.removeEventListener('submit', submit));
    });

  return () => off.forEach((fn) => fn());
}
