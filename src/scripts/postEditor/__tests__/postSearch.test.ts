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
