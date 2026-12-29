// @vitest-environment happy-dom
/** "+ Product": the search, and the block it leaves in the post. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Editor } from '@tiptap/core';
import type { Block, PostDoc } from '@/lib/posts/types';
import { createEditor } from '../index';
import { initToolbar } from '../toolbar';
import { toDoc } from '../toDoc';

/** As PostEditorBar draws them. */
const PAGE = `
  <div id="editor"></div>
  <div id="bar"><button type="button" data-command="product"></button></div>
  <dialog data-product-picker>
    <button type="button" data-picker-close>Cancel</button>
    <button type="button" data-picker-add>Add</button>
    <input type="search" data-picker-search />
    <select data-picker-brand></select>
    <select data-picker-sort>
      <option value="">Shop order</option>
      <option value="az">A to Z</option>
      <option value="low">Price, low first</option>
      <option value="high">Price, high first</option>
    </select>
    <input type="checkbox" data-picker-stock checked />
    <div data-picker-categories></div>
    <p data-picker-status></p>
    <a data-picker-sign-in hidden>Sign in</a>
    <ul data-picker-results></ul>
    <ul data-picker-tray></ul>
  </dialog>`;

const hit = (id: string, name: string, over = {}) => ({
  id,
  name,
  price: 25,
  image: `https://img.test/${id}.jpg`,
  brand: '',
  categories: [] as string[],
  soldOut: false,
  ...over,
});
const CATALOG = [
  hit('A', 'Alpha Deck', { brand: 'Zeta', categories: ['DECKS'], price: 60 }),
  hit('B', '<b>Bravo</b> Tee', {
    brand: 'Acme',
    categories: ['TEES'],
    soldOut: true,
  }),
  hit('C', 'Charlie Wheels', { brand: 'Acme', categories: ['WHEELS'] }),
];
const CATEGORIES = [
  { id: 'DECKS', name: 'Decks' },
  { id: 'TEES', name: 'Tees' },
  { id: 'WHEELS', name: 'Wheels' },
];

const fetchMock = vi.fn();
const respond = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status });
/** How many the shop has of each; one not named is not known. */
const STOCK: Record<string, number> = { A: 4, B: 0 };
const found = async (url: string) => {
  const asked = new URL(url, 'http://shop.test').searchParams;
  const ids = asked.get('ids')?.split(',');
  if (ids) {
    return respond(200, {
      ok: true,
      products: CATALOG.filter((one) => ids.includes(one.id)).map((one) => ({
        ...one,
        stock: STOCK[one.id] ?? null,
      })),
    });
  }
  return respond(200, {
    ok: true,
    products: CATALOG,
    categories: CATEGORIES,
  });
};

let editor: Editor | undefined;

const block = (...names: [string, string][]): Block => ({
  type: 'products',
  attrs: { items: names.map(([id, name]) => ({ id, name })) },
});

function open(blocks: Block[] = [], missing: string[] = []) {
  document.body.innerHTML = PAGE;
  const doc: PostDoc = {
    type: 'doc',
    content: [...blocks, { type: 'paragraph' }],
  };
  editor = createEditor(
    document.getElementById('editor')!,
    doc,
    () => {},
    undefined,
    new Set(missing)
  );
  initToolbar(document.getElementById('bar')!, editor);
  return editor;
}

const $ = <T extends HTMLElement = HTMLButtonElement>(selector: string) =>
  document.querySelector<T>(selector)!;
const dialog = () => $<HTMLDialogElement>('[data-product-picker]');
const status = () => $('[data-picker-status]').textContent;
const cards = () => [
  ...document.querySelectorAll<HTMLButtonElement>(
    '[data-picker-results] button'
  ),
];
const card = (id: string) => $(`[data-picker-results] button[data-id="${id}"]`);
const shown = () => cards().map((one) => one.dataset.id);
const on = () =>
  cards()
    .filter((one) => one.getAttribute('aria-pressed') === 'true')
    .map((one) => one.dataset.id);
const wait = () => vi.advanceTimersByTimeAsync(300);
const picked = () =>
  toDoc(editor!.getJSON()).content.flatMap((one) =>
    one.type === 'products' ? [one.attrs.items.map((item) => item.id)] : []
  );
const chip = (name: string) =>
  [
    ...document.querySelectorAll<HTMLButtonElement>('[data-products] button'),
  ].find((button) => button.getAttribute('aria-label') === name)!;

function search(text: string) {
  const input = $<HTMLInputElement>('[data-picker-search]');
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}
function choose(selector: string, value: string) {
  const select = $<HTMLSelectElement>(selector);
  select.value = value;
  select.dispatchEvent(new Event('change', { bubbles: true }));
}
const tab = (name: string) =>
  [
    ...document.querySelectorAll<HTMLButtonElement>(
      '[data-picker-categories] button'
    ),
  ].find((button) => button.firstChild!.textContent === name)!;
async function start() {
  $('[data-command="product"]').click();
  await wait();
}
const showAll = () => $('[data-picker-stock]').click();
const move = (label: string) => $(`[aria-label="${label}"]`).click();

beforeEach(() => {
  vi.useFakeTimers();
  fetchMock.mockReset().mockImplementation(found);
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  editor?.destroy();
  editor = undefined;
  document.body.innerHTML = '';
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('adding Products', () => {
  it('shows photo, brand, name, price and sold-out state', async () => {
    open();
    await start();
    expect(dialog().open).toBe(true);
    // Sold out ones are left out until asked for.
    expect(shown()).toEqual(['A', 'C']);
    showAll();

    expect(card('A').textContent).toContain('Zeta');
    expect(card('A').textContent).toContain('Alpha Deck');
    expect(card('A').textContent).toContain('$60.00');
    expect(card('A').textContent).not.toContain('Out of Stock');
    expect(card('A').querySelector('img')!.getAttribute('src')).toContain(
      'A.jpg'
    );
    expect(card('B').textContent).toContain('Out of Stock');
    // A name is text, whatever it looks like.
    expect(card('B').querySelector('b:not(.post-picker-number)')).toBeNull();
    expect(status()).toBe('3 of 3 Products');
  });

  it('narrows by words, brand and category, which count each other', async () => {
    open();
    await start();

    search('acme');
    expect(shown()).toEqual(['C']);
    search('');

    choose('[data-picker-brand]', 'Acme');
    expect(shown()).toEqual(['C']);
    expect(tab('All').textContent).toBe('All1');
    expect(tab('Decks').disabled).toBe(true);
    choose('[data-picker-brand]', '');

    tab('Decks').click();
    expect(shown()).toEqual(['A']);
    expect(tab('Decks').getAttribute('aria-pressed')).toBe('true');
    expect($('[data-picker-brand]').textContent).toBe('All brandsZeta (1)');

    search('wheels');
    expect(shown()).toEqual([]);
    expect(status()).toContain('No Products match that.');
    tab('All').click();
    expect(shown()).toEqual(['C']);
  });

  it.each([
    ['az', ['A', 'C']],
    ['low', ['C', 'A']],
    ['high', ['A', 'C']],
    ['', ['A', 'C']],
  ])('sorts by %j', async (order, ids) => {
    open();
    await start();

    choose('[data-picker-sort]', order);

    expect(shown()).toEqual(ids);
  });

  it('adds what is picked, in the order picked, through any filter', async () => {
    open();
    await start();
    expect($('[data-picker-add]').disabled).toBe(true);

    search('wheels');
    card('C').click();
    search('alpha');
    card('A').click();
    search('');
    expect(on()).toEqual(['A', 'C']);
    expect(card('C').querySelector('.post-picker-number')!.textContent).toBe(
      '1'
    );
    expect($('[data-picker-add]').textContent).toBe('Add (2)');
    $('[data-picker-add]').click();

    expect(dialog().open).toBe(false);
    expect(picked()).toEqual([['C', 'A']]);
    expect(toDoc(editor!.getJSON()).content[0]).toEqual(
      block(['C', 'Charlie Wheels'], ['A', 'Alpha Deck'])
    );
  });

  it('reorders and removes in the strip', async () => {
    open();
    await start();
    card('A').click();
    card('C').click();

    move('Move Charlie Wheels earlier');
    expect(card('C').querySelector('.post-picker-number')!.textContent).toBe(
      '1'
    );
    expect($('[aria-label="Move Charlie Wheels earlier"]').disabled).toBe(true);
    move('Remove Alpha Deck');
    expect(on()).toEqual(['C']);
    $('[data-picker-add]').click();

    expect(picked()).toEqual([['C']]);
  });

  it('adds nothing when cancelled, and starts afresh next time', async () => {
    open();
    await start();
    card('A').click();
    search('alpha');
    $('[data-picker-close]').click();

    expect(dialog().open).toBe(false);
    expect(picked()).toEqual([]);

    await start();
    expect(on()).toEqual([]);
    expect(shown()).toEqual(['A', 'C']);
    card('C').click();
    $('[data-picker-add]').click();
    expect(picked()).toEqual([['C']]);
  });

  it.each([
    [
      'the catalog is down',
      async () =>
        respond(503, {
          ok: false,
          message: 'The Products could not be loaded.',
        }),
      'The Products could not be loaded.',
    ],
    [
      'there is no connection',
      async () => {
        throw new TypeError('offline');
      },
      'No connection.',
    ],
    [
      'the writer is signed out',
      async () => respond(401, { ok: false }),
      'You are signed out.',
    ],
  ])('says so when %s', async (_, server, message) => {
    open();
    fetchMock.mockImplementation(server);
    await start();

    expect(cards()).toHaveLength(0);
    expect(status()).toContain(message);
    expect($('[data-picker-sign-in]').hidden).toBe(
      message !== 'You are signed out.'
    );
  });

  it('ignores an older answer that comes last', async () => {
    open();
    let late!: (response: Response) => void;
    fetchMock.mockImplementationOnce(
      () => new Promise<Response>((resolve) => (late = resolve))
    );
    await start();
    $('[data-picker-close]').click();
    await start();

    late(respond(503, { ok: false, message: 'Old news.' }));
    await wait();

    expect(status()).toBe('2 of 3 Products');
  });

  it('takes no more than a block can hold', async () => {
    const many = Array.from({ length: 49 }, (_, i): [string, string] => [
      `X${i}`,
      `Old ${i}`,
    ]);
    open([block(...many, ['GONE', 'Gone Deck'])], ['GONE']);
    chip('Gone Deck is not in the shop any more. Find it again').click();
    await wait();
    search('');

    card('A').click();

    // One place: the one being replaced.
    expect(cards().map((one) => one.disabled)).toEqual([false, true]);
  });
});

describe('the Products block', () => {
  it('names each Product, and removes one or the lot', async () => {
    open([block(['A', 'Alpha Deck'], ['C', 'Charlie Wheels'])]);
    expect($('[data-products]').textContent).toContain('Alpha Deck');

    chip('Remove Alpha Deck').click();
    expect(picked()).toEqual([['C']]);

    chip('Remove Charlie Wheels').click();
    expect(picked()).toEqual([]);
    expect(document.querySelector('[data-products]')).toBeNull();
  });

  it('edits what a block holds, picked and in the strip', async () => {
    open([block(['C', 'Charlie Wheels'])]);
    chip('Edit Products').click();
    await wait();

    expect(on()).toEqual(['C']);
    expect($('[data-picker-tray]').querySelectorAll('li')).toHaveLength(1);
    expect($('[data-picker-add]').textContent).toBe('Save (1)');

    card('A').click();
    $('[data-picker-add]').click();
    expect(picked()).toEqual([['C', 'A']]);
  });

  it('lists what it holds first, in order, sold out or not', async () => {
    open([block(['C', 'Charlie Wheels'], ['B', '<b>Bravo</b> Tee'])]);
    chip('Edit Products').click();
    await wait();
    expect(shown()).toEqual(['C', 'B', 'A']);

    move('Move Charlie Wheels later');
    expect(shown()).toEqual(['B', 'C', 'A']);

    // A pick made now stays where it is.
    card('A').click();
    expect(shown()).toEqual(['B', 'C', 'A']);
  });

  it('keeps one the shop has lost, by name, until taken off', async () => {
    open([block(['GONE', 'Gone Deck'])], ['GONE']);
    chip('Edit Products').click();
    await wait();

    expect($('[data-picker-tray]').textContent).toContain('Gone Deck');
    move('Remove Gone Deck');
    $('[data-picker-add]').click();

    expect(picked()).toEqual([]);
  });

  it('drops the block when every Product is taken off', async () => {
    open([block(['A', 'Alpha Deck'])]);
    chip('Edit Products').click();
    await wait();
    card('A').click();
    expect($('[data-picker-add]').textContent).toBe('Save');
    $('[data-picker-add]').click();

    expect(picked()).toEqual([]);
  });

  it('flags one the shop no longer has, and searches for it by name', async () => {
    open([block(['A', 'Alpha Deck'], ['GONE', 'Charlie'])], ['GONE']);
    expect($('[data-products]').textContent).toContain(
      'not in the shop any more'
    );

    chip('Charlie is not in the shop any more. Find it again').click();
    await wait();

    expect($<HTMLInputElement>('[data-picker-search]').value).toBe('Charlie');
    expect(shown()).toEqual(['C']);
    card('C').click();
    $('[data-picker-add]').click();
    // In the missing one's place.
    expect(picked()).toEqual([['A', 'C']]);
    expect($('[data-products]').textContent).not.toContain('any more');
  });

  it('does not list a Product twice after a replacement', async () => {
    open([block(['A', 'Alpha Deck'], ['GONE', 'Alpha'])], ['GONE']);
    chip('Alpha is not in the shop any more. Find it again').click();
    await wait();
    card('A').click();
    $('[data-picker-add]').click();

    expect(picked()).toEqual([['A']]);
  });

  it('keeps the stored name of one that is not replaced', () => {
    const doc = block(['GONE', 'Gone Deck']);
    open([doc], ['GONE']);
    expect(toDoc(editor!.getJSON()).content[0]).toEqual(doc);
  });
});

describe('choosing how Products are laid out', () => {
  const two = block(['A', 'Alpha Deck'], ['C', 'Charlie Wheels']) as Extract<
    Block,
    { type: 'products' }
  >;
  const choice = (name: string) =>
    [
      ...document.querySelectorAll<HTMLButtonElement>(
        '[data-products] [role="group"] button'
      ),
    ].find((button) => button.textContent === name)!;
  const pressed = () =>
    ['Grid', 'Swipe row', 'List'].filter(
      (name) => choice(name).getAttribute('aria-pressed') === 'true'
    );
  const stored = () =>
    toDoc(editor!.getJSON()).content.flatMap((one) =>
      one.type === 'products' ? [one.attrs] : []
    )[0];

  it('starts as a grid, which is stored as nothing', () => {
    open([two]);

    expect(pressed()).toEqual(['Grid']);
    expect(stored()).not.toHaveProperty('style');
  });

  it('keeps the choice with the block, and takes it back', () => {
    open([two]);

    choice('Swipe row').click();
    expect(pressed()).toEqual(['Swipe row']);
    expect(stored()).toMatchObject({ style: 'swipe' });

    choice('Grid').click();
    expect(stored()).not.toHaveProperty('style');
  });

  it('keeps it when a Product is taken out', () => {
    open([two]);
    choice('List').click();

    chip('Remove Alpha Deck').click();

    expect(stored()).toEqual({
      items: [{ id: 'C', name: 'Charlie Wheels' }],
      style: 'list',
    });
    expect(pressed()).toEqual(['List']);
  });

  it('shows the stored choice when a post is opened', () => {
    open([{ type: 'products', attrs: { ...two.attrs, style: 'list' } }]);

    expect(pressed()).toEqual(['List']);
  });
});

describe('a Products block', () => {
  const rows = () => [
    ...document.querySelectorAll<HTMLElement>('[data-products] li'),
  ];
  const THREE = block(
    ['A', 'Alpha Deck'],
    ['B', '<b>Bravo</b> Tee'],
    ['C', 'Charlie Wheels']
  );

  it('shows each Product with its photo, price and stock', async () => {
    open([THREE]);
    await wait();

    const [alpha, bravo, charlie] = rows();
    expect(alpha.textContent).toContain('$60.00');
    expect(alpha.textContent).toContain('4 in stock');
    expect(alpha.querySelector('img')!.getAttribute('src')).toContain('A.jpg');
    expect(bravo.textContent).toContain('Out of Stock');
    expect(bravo.querySelector('b')).toBeNull();
    expect(charlie.textContent).not.toMatch(/in stock|Out of Stock/);
  });

  it('draws them in the layout the block has', async () => {
    open([THREE]);
    const layout = () =>
      document.querySelector<HTMLElement>('[data-products] ul')!.dataset.layout;
    expect(layout()).toBe('grid');

    chip('Swipe row layout').click();
    expect(layout()).toBe('swipe');
    chip('List layout').click();
    expect(layout()).toBe('list');
  });

  it('keeps its move arrows when the prices arrive', async () => {
    open([THREE]);
    await wait();

    expect(chip('Move up')).toBeDefined();
    expect(chip('Move down')).toBeDefined();
  });

  it('asks once, not again for a change of layout', async () => {
    open([THREE]);
    await wait();
    chip('List layout').click();
    await wait();

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('keeps the names when nothing else could be had', async () => {
    fetchMock.mockRejectedValue(new TypeError('offline'));
    open([THREE]);
    await wait();

    expect(rows()).toHaveLength(3);
    expect(rows()[0].textContent).toContain('Alpha Deck');
    expect(chip('Remove Alpha Deck')).toBeDefined();
  });
});
