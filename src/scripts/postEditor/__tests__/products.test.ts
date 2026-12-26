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
    <p data-picker-status></p>
    <a data-picker-sign-in hidden>Sign in</a>
    <ul data-picker-results></ul>
  </dialog>`;

const hit = (id: string, name: string, over = {}) => ({
  id,
  name,
  price: 25,
  image: `https://img.test/${id}.jpg`,
  soldOut: false,
  ...over,
});
const CATALOG = [
  hit('A', 'Alpha Deck'),
  hit('B', '<b>Bravo</b> Tee', { soldOut: true }),
  hit('C', 'Charlie Wheels'),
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
  const q = asked.get('q')!;
  return respond(200, {
    ok: true,
    products: CATALOG.filter((one) =>
      one.name.toLowerCase().includes(q.toLowerCase())
    ),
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
const results = () => [
  ...document.querySelectorAll('[data-picker-results] li'),
];
const boxes = () =>
  results().map((row) => row.querySelector<HTMLInputElement>('input')!);
const wait = () => vi.advanceTimersByTimeAsync(300);
const picked = () =>
  toDoc(editor!.getJSON()).content.flatMap((one) =>
    one.type === 'products' ? [one.attrs.items.map((item) => item.id)] : []
  );
const chip = (name: string) =>
  [
    ...document.querySelectorAll<HTMLButtonElement>('[data-products] button'),
  ].find((button) => button.getAttribute('aria-label') === name)!;

async function search(text: string) {
  const input = $<HTMLInputElement>('[data-picker-search]');
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  await wait();
}
async function start() {
  $('[data-command="product"]').click();
  await wait();
}
function tick(index: number) {
  boxes()[index].click();
}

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
  it('shows photo, name, price and sold-out state', async () => {
    open();
    await start();

    expect(dialog().open).toBe(true);
    expect(results()).toHaveLength(3);
    const [alpha, bravo] = results();
    expect(alpha.textContent).toContain('Alpha Deck');
    expect(alpha.textContent).toContain('$25.00');
    expect(alpha.textContent).not.toContain('Out of Stock');
    expect(alpha.querySelector('img')!.getAttribute('src')).toContain('A.jpg');
    expect(bravo.textContent).toContain('Out of Stock');
    // A name is text, whatever it looks like.
    expect(bravo.querySelector('b')).toBeNull();
  });

  it('adds what is ticked, across searches, in the order ticked', async () => {
    open();
    await start();
    expect($('[data-picker-add]').disabled).toBe(true);

    await search('wheels');
    tick(0);
    await search('alpha');
    tick(0);
    await search('');
    expect(boxes().map((box) => box.checked)).toEqual([true, false, true]);
    expect($('[data-picker-add]').textContent).toBe('Add 2');
    $('[data-picker-add]').click();

    expect(dialog().open).toBe(false);
    expect(picked()).toEqual([['C', 'A']]);
    expect(toDoc(editor!.getJSON()).content[0]).toEqual(
      block(['C', 'Charlie Wheels'], ['A', 'Alpha Deck'])
    );
  });

  it('adds nothing when cancelled, and starts afresh next time', async () => {
    open();
    await start();
    tick(0);
    $('[data-picker-close]').click();

    expect(dialog().open).toBe(false);
    expect(picked()).toEqual([]);

    await start();
    expect(boxes().some((box) => box.checked)).toBe(false);
    tick(1);
    $('[data-picker-add]').click();
    expect(picked()).toEqual([['B']]);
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
      'No connection. Try again.',
    ],
    [
      'the writer is signed out',
      async () => respond(401, { ok: false }),
      'You are signed out.',
    ],
    ['nothing matches', found, 'No Products match that.'],
  ])('says so when %s', async (_, server, message) => {
    open();
    await start();
    fetchMock.mockImplementation(server);

    await search('zzz');

    expect(results()).toHaveLength(0);
    expect(status()).toContain(message);
    expect($('[data-picker-sign-in]').hidden).toBe(
      message !== 'You are signed out.'
    );
  });

  it('keeps the newest search when an older answer comes last', async () => {
    open();
    await start();
    let late!: (response: Response) => void;
    fetchMock.mockImplementationOnce(
      () => new Promise<Response>((resolve) => (late = resolve))
    );
    await search('alpha');
    await search('wheels');

    late(await found('http://shop.test?q=alpha'));
    await wait();

    expect(results().map((row) => row.textContent)).toEqual([
      expect.stringContaining('Charlie Wheels'),
    ]);
  });

  it('takes no more than a block can hold', async () => {
    const many = Array.from({ length: 49 }, (_, i): [string, string] => [
      `X${i}`,
      `Old ${i}`,
    ]);
    open([block(...many, ['GONE', 'Gone Deck'])], ['GONE']);
    chip('Gone Deck is not in the shop any more. Find it again').click();
    await wait();
    await search('');

    tick(0);

    // One place: the one being replaced.
    expect(boxes().map((box) => box.disabled)).toEqual([false, true, true]);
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

  it('flags one the shop no longer has, and searches for it by name', async () => {
    open([block(['A', 'Alpha Deck'], ['GONE', 'Charlie'])], ['GONE']);
    expect($('[data-products]').textContent).toContain(
      'not in the shop any more'
    );

    chip('Charlie is not in the shop any more. Find it again').click();
    await wait();

    expect($<HTMLInputElement>('[data-picker-search]').value).toBe('Charlie');
    expect(results()).toHaveLength(1);
    tick(0);
    $('[data-picker-add]').click();
    // In the missing one's place.
    expect(picked()).toEqual([['A', 'C']]);
    expect($('[data-products]').textContent).not.toContain('any more');
  });

  it('does not list a Product twice after a replacement', async () => {
    open([block(['A', 'Alpha Deck'], ['GONE', 'Alpha'])], ['GONE']);
    chip('Alpha is not in the shop any more. Find it again').click();
    await wait();
    tick(0);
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
  const cards = () => [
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

    const [alpha, bravo, charlie] = cards();
    expect(alpha.textContent).toContain('$25.00');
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

    expect(cards()).toHaveLength(3);
    expect(cards()[0].textContent).toContain('Alpha Deck');
    expect(chip('Remove Alpha Deck')).toBeDefined();
  });
});
