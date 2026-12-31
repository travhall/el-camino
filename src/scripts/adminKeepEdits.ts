/**
 * A settings page with several forms reloads when one of them is saved, which
 * would throw away whatever is typed in the others. Each `<form data-keep="…">`
 * (the value is the name to say out loud) has its changed controls set aside on
 * submit and filled back in after the reload, and `#unsaved-notice` says which
 * forms still need saving. Without JavaScript the forms post as they always did.
 *
 * Hoisted module, no inline script (see the CSP note in CLAUDE.md). Run it after
 * the page's own script, so that script hears the restored values change.
 */

const PREFIX = 'admin-kept-edits:';

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
/** [control name, what was typed or chosen; a boolean for a checkbox] */
type Edit = [string, string | boolean];
type Kept = Record<string, Edit[]>;

const isCheckbox = (el: Control): el is HTMLInputElement =>
  el.type === 'checkbox';
const isRadio = (el: Control): el is HTMLInputElement => el.type === 'radio';

function controls(form: HTMLFormElement): Control[] {
  return [...form.querySelectorAll<Control>('input, select, textarea')].filter(
    (el) => el.name && !['hidden', 'submit', 'button'].includes(el.type)
  );
}

/** What differs from what the server sent. */
function editOf(el: Control): Edit | null {
  if (isCheckbox(el)) {
    return el.checked === el.defaultChecked ? null : [el.name, el.checked];
  }
  if (isRadio(el)) {
    return el.checked && !el.defaultChecked ? [el.name, el.value] : null;
  }
  if (el.tagName === 'SELECT') {
    const options = [...(el as HTMLSelectElement).options];
    // With nothing marked selected, a browser shows the first option
    const sent = options.find((o) => o.defaultSelected) ?? options[0];
    return el.value === (sent?.value ?? '') ? null : [el.name, el.value];
  }
  const text = el as HTMLInputElement | HTMLTextAreaElement;
  return text.value === text.defaultValue ? null : [el.name, text.value];
}

function fill(form: HTMLFormElement, [name, value]: Edit): void {
  const el = controls(form).find(
    (c) => c.name === name && (!isRadio(c) || c.value === value)
  );
  if (!el) return;
  // What is kept has to be on screen, or "not saved yet" points at nothing
  el.closest('details')?.setAttribute('open', '');
  if (isCheckbox(el)) el.checked = value === true;
  else if (isRadio(el)) el.checked = true;
  else el.value = String(value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

const keyOf = (doc: Document) =>
  PREFIX + (doc.defaultView?.location.pathname ?? '');

const keepable = (doc: Document) => [
  ...doc.querySelectorAll<HTMLFormElement>('form[data-keep]'),
];

/** Whether anything in the form, or any form, differs from the server's. */
export function hasEdits(doc: Document, only?: HTMLFormElement): boolean {
  return (only ? [only] : [...doc.querySelectorAll('form')]).some((form) =>
    controls(form).some((control) => editOf(control) !== null)
  );
}

/** Set aside what is typed, before the page reloads; `except` is being saved. */
export function stash(
  doc: Document,
  except: EventTarget | null = null,
  storage: Storage = sessionStorage
): void {
  const next: Kept = {};
  for (const form of keepable(doc)) {
    if (form === except) continue;
    const edits = controls(form)
      .map(editOf)
      .filter((e): e is Edit => e !== null);
    if (edits.length > 0) next[form.dataset.keep!] = edits;
  }
  try {
    if (Object.keys(next).length > 0) {
      storage.setItem(keyOf(doc), JSON.stringify(next));
    } else {
      storage.removeItem(keyOf(doc));
    }
  } catch {
    // Storage blocked: the save still goes through
  }
}

export function init(
  doc: Document = document,
  storage: Storage = sessionStorage
): () => void {
  const key = keyOf(doc);

  let kept: Kept = {};
  try {
    kept = JSON.parse(storage.getItem(key) ?? '{}');
    storage.removeItem(key);
  } catch {
    // Storage blocked or garbled: nothing to bring back
  }

  const restored: string[] = [];
  for (const form of keepable(doc)) {
    const name = form.dataset.keep!;
    if (!kept[name]) continue;
    for (const edit of kept[name]) fill(form, edit);
    restored.push(name);
  }

  const notice = doc.getElementById('unsaved-notice');
  if (notice && restored.length > 0) {
    notice.textContent = `Not saved yet: ${restored.join(', ')}. What you typed is still there. Press its Save button to keep it.`;
    notice.hidden = false;
  }

  const onSubmit = (event: Event) => {
    // A script that handles the submit in place keeps the page, edits and all
    if (event.defaultPrevented) return;
    stash(doc, event.target, storage);
  };
  doc.addEventListener('submit', onSubmit);

  return () => doc.removeEventListener('submit', onSubmit);
}
