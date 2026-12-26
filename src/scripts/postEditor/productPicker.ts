/**
 * The search behind "+ Product": the native `<dialog data-product-picker>` in
 * PostEditorBar, where Products are ticked and added.
 */
import { toNetlifyImageCDN } from '@/lib/image/netlifyImageCDN';
import { MoneyUtils } from '@/lib/square/money';
import type { ProductHit } from '@/lib/posts/productSearch';

/** What a block keeps of a Product. */
export interface Picked {
  id: string;
  name: string;
}

/** The store's limit for one block. */
export const MAX_PICKS = 50;

type Hit = ProductHit & { soldOut: boolean };

interface Asked {
  /** Already in the search box: the name of a Product that has gone. */
  query?: string;
  limit?: number;
  done: (items: Picked[]) => void;
}

/** While the writer is still typing. */
const TYPING_MS = 250;

function wire(dialog: HTMLDialogElement) {
  const find = <T extends HTMLElement = HTMLButtonElement>(selector: string) =>
    dialog.querySelector<T>(selector)!;
  const search = find<HTMLInputElement>('[data-picker-search]');
  const status = find<HTMLElement>('[data-picker-status]');
  const signIn = find<HTMLAnchorElement>('[data-picker-sign-in]');
  const results = find<HTMLElement>('[data-picker-results]');
  const add = find('[data-picker-add]');

  let asked: Asked;
  /** Ticked so far, in that order, whatever is on screen now. */
  const chosen = new Map<string, string>();
  /** Which search is the latest: an earlier answer may arrive later. */
  let latest = 0;
  let typing: ReturnType<typeof setTimeout> | undefined;

  function count() {
    add.disabled = !chosen.size;
    add.textContent = chosen.size ? `Add ${chosen.size}` : 'Add';
    const full = chosen.size >= (asked.limit ?? MAX_PICKS);
    for (const box of results.querySelectorAll('input')) {
      box.disabled = full && !box.checked;
    }
  }

  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '') =>
    Object.assign(document.createElement(tag), { textContent: text });

  function row({ id, name, price, image, soldOut }: Hit) {
    const box = make('input');
    box.type = 'checkbox';
    box.checked = chosen.has(id);
    box.addEventListener('change', () => {
      if (box.checked) chosen.set(id, name);
      else chosen.delete(id);
      count();
    });
    const picture = make('img');
    picture.src = toNetlifyImageCDN(image, 96);
    picture.alt = '';
    picture.loading = 'lazy';
    const words = make('span');
    words.append(
      make('strong', name),
      make('span', MoneyUtils.format(MoneyUtils.fromFloat(price)))
    );
    if (soldOut) words.append(make('em', 'Out of Stock'));
    // The whole row is the target.
    const label = make('label');
    label.append(box, picture, words);
    const item = make('li');
    item.append(label);
    return item;
  }

  async function look() {
    const mine = ++latest;
    signIn.hidden = true;
    status.textContent = 'Searching…';
    let hits: Hit[] = [];
    let message = 'No connection. Try again.';
    try {
      const response = await fetch(
        `/api/admin/product-search?q=${encodeURIComponent(search.value)}`,
        { headers: { Accept: 'application/json' } }
      );
      const body = await response.json().catch(() => null);
      if (mine !== latest) return;
      if (response.status === 401) {
        signIn.hidden = false;
        message = 'You are signed out. Sign in, then search again.';
      } else if (response.ok && body?.ok) {
        hits = body.products;
        message = hits.length ? '' : 'No Products match that.';
      } else {
        message = body?.message ?? 'That search did not work. Try again.';
      }
    } catch {
      if (mine !== latest) return;
    }
    status.textContent = message;
    results.replaceChildren(...hits.map(row));
    count();
  }

  search.addEventListener('input', () => {
    clearTimeout(typing);
    typing = setTimeout(() => void look(), TYPING_MS);
  });
  find('[data-picker-close]').addEventListener('click', () => dialog.close());
  add.addEventListener('click', () => {
    dialog.close();
    asked.done([...chosen].map(([id, name]) => ({ id, name })));
  });

  return (next: Asked) => {
    asked = next;
    chosen.clear();
    clearTimeout(typing);
    search.value = next.query ?? '';
    results.replaceChildren();
    count();
    dialog.showModal();
    // Typing comes first, except where the answer is already there to read.
    if (!next.query) search.focus();
    void look();
  };
}

const wired = new WeakMap<HTMLDialogElement, (asked: Asked) => void>();

export function pickProducts(asked: Asked): void {
  const dialog = document.querySelector<HTMLDialogElement>(
    'dialog[data-product-picker]'
  );
  if (!dialog) return;
  let open = wired.get(dialog);
  if (!open) wired.set(dialog, (open = wire(dialog)));
  open(asked);
}
