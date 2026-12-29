/**
 * What "+ Product" opens: the native `<dialog data-product-picker>` in
 * PostEditorBar. Every Product is there to browse and filter; the ones picked
 * sit in a strip along the bottom, in the order they will appear.
 */
import { toNetlifyImageCDN } from '@/lib/image/netlifyImageCDN';
import { MoneyUtils } from '@/lib/square/money';
import type { PickerCategory, PickerProduct } from '@/lib/posts/productSearch';

/** What a block keeps of a Product. */
export interface Picked {
  id: string;
  name: string;
}

/** The store's limit for one block. */
export const MAX_PICKS = 50;

interface Asked {
  /** Already in the search box: the name of a Product that has gone. */
  query?: string;
  limit?: number;
  /** Editing a block: what it holds. */
  chosen?: Picked[];
  done: (items: Picked[]) => void;
}

const SORTS: Record<string, (a: PickerProduct, b: PickerProduct) => number> = {
  az: (a, b) => a.name.localeCompare(b.name),
  low: (a, b) => a.price - b.price,
  high: (a, b) => b.price - a.price,
};

const make = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> = {},
  ...children: (Node | string)[]
) => {
  const element = Object.assign(document.createElement(tag), props);
  element.append(...children);
  return element;
};

function picture(product: PickerProduct | undefined, width: number) {
  if (!product?.image) return make('span', { className: 'post-picker-blank' });
  return make('img', {
    src: toNetlifyImageCDN(product.image, width),
    alt: '',
    loading: 'lazy',
  });
}

function wire(dialog: HTMLDialogElement) {
  const find = <T extends HTMLElement = HTMLButtonElement>(selector: string) =>
    dialog.querySelector<T>(selector)!;
  const search = find<HTMLInputElement>('[data-picker-search]');
  const brand = find<HTMLSelectElement>('[data-picker-brand]');
  const sort = find<HTMLSelectElement>('[data-picker-sort]');
  const inStock = find<HTMLInputElement>('[data-picker-stock]');
  const tabs = find<HTMLElement>('[data-picker-categories]');
  const status = find<HTMLElement>('[data-picker-status]');
  const signIn = find<HTMLAnchorElement>('[data-picker-sign-in]');
  const results = find<HTMLElement>('[data-picker-results]');
  const tray = find<HTMLElement>('[data-picker-tray]');
  const add = find('[data-picker-add]');
  const title = dialog.querySelector('h2');

  let asked: Asked;
  let all: PickerProduct[] = [];
  let categories: PickerCategory[] = [];
  /** The tab that is on. Empty is every category. */
  let category = '';
  /** Picked, in order: id to name, so one the shop has lost is still listed. */
  const chosen = new Map<string, string>();
  /** What the block being edited held: listed first, however it is filtered. */
  let held = new Set<string>();
  /** Which fetch is the latest: an earlier answer may arrive later. */
  let latest = 0;

  const byId = (id: string) => all.find((product) => product.id === id);
  const limit = () => asked.limit ?? MAX_PICKS;

  /** Whether a Product passes the filters, but for the one being counted. */
  function passes(product: PickerProduct, but?: 'brand' | 'category') {
    const words = search.value.trim().toLowerCase();
    return (
      (but === 'category' ||
        !category ||
        product.categories.includes(category)) &&
      (but === 'brand' || !brand.value || product.brand === brand.value) &&
      // One already in the block is shown, sold out or not.
      (!inStock.checked || !product.soldOut || held.has(product.id)) &&
      `${product.name} ${product.brand}`.toLowerCase().includes(words)
    );
  }

  function drawBrands() {
    const was = brand.value;
    const counts = new Map<string, number>(was ? [[was, 0]] : []);
    for (const product of all.filter((one) => passes(one, 'brand'))) {
      if (!product.brand) continue;
      counts.set(product.brand, (counts.get(product.brand) ?? 0) + 1);
    }
    brand.replaceChildren(
      make('option', { value: '', textContent: 'All brands' }),
      ...[...counts.keys()].sort().map((name) =>
        make('option', {
          value: name,
          textContent: `${name} (${counts.get(name)})`,
        })
      )
    );
    brand.value = was;
  }

  function drawTabs() {
    const within = all.filter((one) => passes(one, 'category'));
    tabs.replaceChildren(
      ...[{ id: '', name: 'All' }, ...categories].map(({ id, name }) => {
        const count = id
          ? within.filter((one) => one.categories.includes(id)).length
          : within.length;
        const tab = make(
          'button',
          { type: 'button', disabled: !count && id !== category },
          name,
          make('small', { textContent: String(count) })
        );
        tab.dataset.category = id;
        tab.setAttribute('aria-pressed', String(id === category));
        tab.addEventListener('click', () => {
          category = id;
          draw();
          tabs
            .querySelector<HTMLElement>(`[data-category="${id}"]`)
            ?.focus({ preventScroll: true });
        });
        return tab;
      })
    );
  }

  function card(product: PickerProduct) {
    const { id, name, price, soldOut } = product;
    const button = make(
      'button',
      { type: 'button' },
      picture(product, 320),
      make('small', { textContent: product.brand }),
      make('span', { textContent: name }),
      make(
        'span',
        { className: 'post-picker-facts' },
        make('strong', {
          textContent: MoneyUtils.format(MoneyUtils.fromFloat(price)),
        }),
        ...(soldOut ? [make('em', { textContent: 'Out of Stock' })] : [])
      ),
      make('b', { className: 'post-picker-number' })
    );
    button.dataset.id = id;
    button.addEventListener('click', () => {
      if (chosen.has(id)) chosen.delete(id);
      else chosen.set(id, name);
      mark();
    });
    return make('li', {}, button);
  }

  function inTray([id, name]: [string, string], index: number) {
    const item = make('li', { title: name });
    const step = (by: -1 | 1) => {
      const button = make('button', {
        type: 'button',
        textContent: by < 0 ? '‹' : '›',
        disabled: index + by < 0 || index + by >= chosen.size,
      });
      button.setAttribute(
        'aria-label',
        `Move ${name} ${by < 0 ? 'earlier' : 'later'}`
      );
      button.addEventListener('click', () => {
        const order = [...chosen];
        [order[index + by], order[index]] = [order[index], order[index + by]];
        chosen.clear();
        for (const [key, value] of order) chosen.set(key, value);
        // The cards of what was held are listed in this order.
        draw();
      });
      return button;
    };
    const remove = make('button', { type: 'button', textContent: '×' });
    remove.setAttribute('aria-label', `Remove ${name}`);
    remove.addEventListener('click', () => {
      chosen.delete(id);
      mark();
    });
    const product = byId(id);
    const shown = product?.image
      ? picture(product, 112)
      : make('span', { className: 'post-picker-name', textContent: name });
    const number = make('b', { textContent: String(index + 1) });
    item.append(number, step(-1), shown, step(1), remove);
    return item;
  }

  /** What is picked, on the cards, the strip and the button. Cards stay put. */
  function mark() {
    const order = [...chosen.keys()];
    const full = order.length >= limit();
    for (const button of results.querySelectorAll('button')) {
      const at = order.indexOf(button.dataset.id!);
      button.setAttribute('aria-pressed', String(at >= 0));
      button.disabled = full && at < 0;
      button.querySelector('.post-picker-number')!.textContent =
        at < 0 ? '' : String(at + 1);
    }
    tray.replaceChildren(...[...chosen].map(inTray));
    // Editing, taking the last one off is a choice too.
    add.disabled = !chosen.size && !asked.chosen;
    const word = asked.chosen ? 'Save' : 'Add';
    add.textContent = chosen.size ? `${word} (${chosen.size})` : word;
  }

  function draw() {
    drawBrands();
    drawTabs();
    const shown = all.filter((product) => passes(product));
    const order = SORTS[sort.value];
    if (order) shown.sort(order);
    const places = [...chosen.keys()];
    const place = ({ id }: PickerProduct) =>
      held.has(id) && chosen.has(id) ? places.indexOf(id) : places.length;
    shown.sort((a, b) => place(a) - place(b));
    results.replaceChildren(...shown.map(card));
    if (all.length) {
      status.textContent = shown.length
        ? `${shown.length} of ${all.length} Products`
        : 'No Products match that. Clear a filter.';
    }
    mark();
  }

  async function load() {
    const mine = ++latest;
    signIn.hidden = true;
    status.textContent = 'Loading…';
    let message = 'No connection. Close this and try again.';
    try {
      const response = await fetch('/api/admin/product-search', {
        headers: { Accept: 'application/json' },
      });
      const body = await response.json().catch(() => null);
      if (mine !== latest) return;
      if (response.status === 401) {
        signIn.hidden = false;
        message = 'You are signed out. Sign in, then open this again.';
      } else if (response.ok && body?.ok) {
        all = body.products;
        categories = body.categories;
        draw();
        return;
      } else {
        message = body?.message ?? 'That did not work. Try again.';
      }
    } catch {
      if (mine !== latest) return;
    }
    status.textContent = message;
  }

  search.addEventListener('input', draw);
  brand.addEventListener('change', draw);
  sort.addEventListener('change', draw);
  inStock.addEventListener('change', draw);
  find('[data-picker-close]').addEventListener('click', () => dialog.close());
  add.addEventListener('click', () => {
    dialog.close();
    asked.done([...chosen].map(([id, name]) => ({ id, name })));
  });

  return (next: Asked) => {
    asked = next;
    all = [];
    categories = [];
    category = '';
    chosen.clear();
    for (const { id, name } of next.chosen ?? []) chosen.set(id, name);
    held = new Set(chosen.keys());
    if (title) {
      title.textContent = next.chosen ? 'Edit Products' : 'Add Products';
    }
    search.value = next.query ?? '';
    brand.value = '';
    sort.value = '';
    inStock.checked = true;
    results.replaceChildren();
    tabs.replaceChildren();
    mark();
    // Browsing comes first, so no keyboard rises over the Products.
    dialog.showModal();
    void load();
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
