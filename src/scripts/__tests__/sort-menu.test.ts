/**
 * The Sort menu over the News and shop grids. Its listeners sit on the
 * document, so each test imports a fresh copy and removes them afterwards.
 */
// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

let listeners: [string, EventListenerOrEventListenerObject][] = [];
let picks: { id: string; value: string }[] = [];

const $ = <T extends HTMLElement>(selector: string) =>
  document.querySelector<T>(selector)!;

const button = () => $<HTMLButtonElement>('#one .sort-menu-button');
const list = () => $('#one .sort-menu-list');
const option = (value: string) =>
  $<HTMLButtonElement>(`#one [data-sort-value="${value}"]`);
const press = (key: string) =>
  document.activeElement!.dispatchEvent(
    new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
  );

const menu = (id: string, name: string) => `
  <div id="${id}" data-sort-menu="${name}">
    <button type="button" class="sort-menu-button" aria-expanded="false">
      Sort <b data-sort-current>Newest first</b>
    </button>
    <div class="sort-menu-list" hidden>
      <button type="button" data-sort-value="newest" aria-pressed="true">Newest first</button>
      <button type="button" data-sort-value="oldest" aria-pressed="false">Oldest first</button>
    </div>
  </div>`;

async function freshInit() {
  vi.resetModules();
  const add = document.addEventListener.bind(document);
  vi.spyOn(document, 'addEventListener').mockImplementation(
    (type: string, listener: EventListenerOrEventListenerObject, o?) => {
      listeners.push([type, listener]);
      add(type, listener, o);
    }
  );
  const mod = await import('../sortMenu');
  mod.init();
  return mod;
}

const onPick = (e: Event) =>
  picks.push((e as CustomEvent<{ id: string; value: string }>).detail);

beforeEach(() => {
  document.body.innerHTML = `${menu('one', 'news-sort')}${menu('two', 'shop-sort')}<button id="elsewhere">x</button>`;
  picks = [];
  document.body.addEventListener('sortpick', onPick);
});

afterEach(() => {
  listeners.forEach(([type, l]) => document.removeEventListener(type, l));
  listeners = [];
  document.body.removeEventListener('sortpick', onPick);
  vi.restoreAllMocks();
});

describe('sortMenu', () => {
  it('opens and closes from its button', async () => {
    await freshInit();
    button().click();
    expect(list().hidden).toBe(false);
    expect(button().getAttribute('aria-expanded')).toBe('true');
    button().click();
    expect(list().hidden).toBe(true);
    expect(button().getAttribute('aria-expanded')).toBe('false');
  });

  it('a second init() adds no second listener', async () => {
    const mod = await freshInit();
    mod.init();
    button().click();
    expect(list().hidden).toBe(false);
  });

  it('closes on a click elsewhere, and when another menu opens', async () => {
    await freshInit();
    button().click();
    $('#elsewhere').click();
    expect(list().hidden).toBe(true);
    button().click();
    $<HTMLButtonElement>('#two .sort-menu-button').click();
    expect(list().hidden).toBe(true);
  });

  it('a pick is announced once, shown on the button, and closes the menu', async () => {
    await freshInit();
    button().click();
    option('oldest').click();
    expect(picks).toEqual([{ id: 'news-sort', value: 'oldest' }]);
    expect($('#one [data-sort-current]').textContent).toBe('Oldest first');
    expect(option('oldest').getAttribute('aria-pressed')).toBe('true');
    expect(option('newest').getAttribute('aria-pressed')).toBe('false');
    expect(list().hidden).toBe(true);
    expect(document.activeElement).toBe(button());
  });

  it('picking the order already chosen only closes', async () => {
    await freshInit();
    button().click();
    option('newest').click();
    expect(picks).toEqual([]);
    expect(list().hidden).toBe(true);
  });

  it('Escape closes and returns to the button', async () => {
    await freshInit();
    button().click();
    option('oldest').focus();
    press('Escape');
    expect(list().hidden).toBe(true);
    expect(document.activeElement).toBe(button());
  });

  it('arrows open the menu on the chosen order and step through it', async () => {
    await freshInit();
    button().focus();
    press('ArrowDown');
    expect(list().hidden).toBe(false);
    expect(document.activeElement).toBe(option('newest'));
    press('ArrowDown');
    expect(document.activeElement).toBe(option('oldest'));
    press('ArrowDown');
    expect(document.activeElement).toBe(option('newest'));
    press('ArrowUp');
    expect(document.activeElement).toBe(option('oldest'));
  });

  it('closes when focus leaves it', async () => {
    await freshInit();
    button().click();
    option('oldest').dispatchEvent(
      new FocusEvent('focusout', {
        bubbles: true,
        relatedTarget: $('#elsewhere'),
      })
    );
    expect(list().hidden).toBe(true);
  });

  it('showSort draws a choice made elsewhere', async () => {
    const mod = await freshInit();
    mod.showSort('news-sort', 'oldest');
    expect($('#one [data-sort-current]').textContent).toBe('Oldest first');
    expect($('#two [data-sort-current]').textContent).toBe('Newest first');
  });
});
