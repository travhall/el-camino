/**
 * The box behind "Link" and "Paste a link" (PostEditorBar.astro): the address,
 * and why it will not do, without closing.
 */
interface Ask {
  title: string;
  /** The words on the button that goes ahead. */
  confirm: string;
  value?: string;
  /** Offers to remove the link that is there. */
  removable?: boolean;
  /** Why this address will not do, or null. */
  refuse: (typed: string) => string | null;
}

/**
 * The address typed, trimmed; `''` to remove the link; null if the box was
 * dismissed.
 */
export function askForLink(ask: Ask): Promise<string | null> {
  const dialog =
    document.querySelector<HTMLDialogElement>('[data-link-dialog]')!;
  const find = <T extends HTMLElement = HTMLElement>(name: string) =>
    dialog.querySelector<T>(`[data-link-${name}]`)!;
  const address = find<HTMLInputElement>('address');
  const error = find('error');
  const remove = find('remove');

  find('title').textContent = ask.title;
  find('ok').textContent = ask.confirm;
  remove.hidden = !ask.removable;
  address.value = ask.value ?? '';
  error.textContent = '';

  return new Promise((resolve) => {
    let answer: string | null = null;
    const done = (value: string) => {
      answer = value;
      dialog.close();
    };
    dialog.querySelector('form')!.onsubmit = (event) => {
      event.preventDefault();
      const typed = address.value.trim();
      const why = typed ? ask.refuse(typed) : 'Type or paste an address.';
      if (why) error.textContent = why;
      else done(typed);
    };
    address.oninput = () => (error.textContent = '');
    remove.onclick = () => done('');
    find('cancel').onclick = () => dialog.close();
    // Also the phone's back gesture and the Escape key.
    dialog.addEventListener('close', () => resolve(answer), { once: true });
    dialog.showModal();
    address.focus();
  });
}
