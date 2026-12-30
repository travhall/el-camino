// @vitest-environment happy-dom
import { describe, it, expect, beforeEach } from 'vitest';
import { init } from '../postSearch';

const PAGE = `
  <input data-post-search />
  <section><ul>
    <li data-search="deck night skate jam">a</li>
    <li data-search="summer camp">b</li>
    <li data-search="untitled" hidden>c</li>
  </ul></section>
  <section><ul><li data-search="privacy policy">d</li></ul></section>
  <p data-no-match hidden></p>`;

const rows = () => [...document.querySelectorAll<HTMLElement>('li')];
const shown = () =>
  rows()
    .filter((row) => !row.hidden && !row.classList.contains('hidden'))
    .map((row) => row.textContent);
const none = () => document.querySelector<HTMLElement>('[data-no-match]')!;

function type(words: string) {
  const box = document.querySelector<HTMLInputElement>('[data-post-search]')!;
  box.value = words;
  box.dispatchEvent(new Event('input'));
}

describe('searching the Posts list', () => {
  beforeEach(() => {
    document.body.innerHTML = PAGE;
    init();
  });

  it('keeps the rows that hold every word, in any order', () => {
    type('  JAM deck ');

    expect(shown()).toEqual(['a']);
    const [, pages] = document.querySelectorAll('section');
    expect(pages.classList.contains('hidden')).toBe(true);
    expect(none().hidden).toBe(true);
  });

  it('says when nothing matches', () => {
    type('zzz');

    expect(shown()).toEqual([]);
    expect(none().hidden).toBe(false);
  });

  it('brings everything back, the hidden ones staying hidden', () => {
    type('zzz');
    type('');

    expect(shown()).toEqual(['a', 'b', 'd']);
    expect(none().hidden).toBe(true);
    expect(document.querySelector('section')!.classList).not.toContain(
      'hidden'
    );
  });

  it('applies what the browser had kept in the box', () => {
    document.body.innerHTML = PAGE;
    document.querySelector<HTMLInputElement>('[data-post-search]')!.value =
      'camp';

    init();

    expect(shown()).toEqual(['b']);
  });
});

describe('narrowing and ordering the Posts list', () => {
  const LIST = `
    <input data-post-search />
    <select data-post-section><option value="">All</option><option>Jam</option></select>
    <select data-post-sort>
      <option value="">Newest</option><option value="edited">Edited</option>
      <option value="event">Event</option><option value="title">Title</option>
    </select>
    <button data-post-fix aria-pressed="false">fix</button>
    <section><ul>
      <li data-search="b" data-title="B" data-section="Jam" data-edited="2026-01-01" data-event="">b</li>
      <li data-search="c" data-title="C" data-section="News" data-edited="2026-03-01" data-event="2027-01-01" data-needs>c</li>
      <li data-search="a" data-title="A" data-section="Jam" data-edited="2026-02-01" data-event="2026-06-01">a</li>
    </ul></section>
    <p data-no-match hidden></p>`;

  beforeEach(() => {
    sessionStorage.clear();
    document.body.innerHTML = LIST;
    init();
  });

  const choose = (name: string, value: string) => {
    const menu = document.querySelector<HTMLSelectElement>(
      `[data-post-${name}]`
    )!;
    menu.value = value;
    menu.dispatchEvent(new Event('change'));
  };

  it('keeps one section', () => {
    choose('section', 'Jam');
    expect(shown()).toEqual(['b', 'a']);
  });

  it('shows only what needs a fix, and then everything again', () => {
    const fix = document.querySelector<HTMLButtonElement>('[data-post-fix]')!;
    fix.click();
    expect(shown()).toEqual(['c']);
    expect(fix.getAttribute('aria-pressed')).toBe('true');
    fix.click();
    expect(shown()).toEqual(['b', 'c', 'a']);
  });

  it.each([
    ['edited', ['c', 'a', 'b']],
    ['event', ['a', 'c', 'b']],
    ['title', ['a', 'b', 'c']],
  ])('orders by %s, and back to how it was drawn', (by, order) => {
    choose('sort', by);
    expect(shown()).toEqual(order);
    choose('sort', '');
    expect(shown()).toEqual(['b', 'c', 'a']);
  });

  it('keeps the menus as they were on the next tab', () => {
    choose('section', 'Jam');
    choose('sort', 'title');

    document.body.innerHTML = LIST;
    init();

    expect(shown()).toEqual(['a', 'b']);
  });

  it('ignores a kept section the tab does not have', () => {
    sessionStorage.setItem('posts-list:section', 'Camp');

    document.body.innerHTML = LIST;
    init();

    expect(shown()).toEqual(['b', 'c', 'a']);
  });
});
