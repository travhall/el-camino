// @vitest-environment happy-dom
import { describe, it, expect, afterEach } from 'vitest';
import { init } from '../unsentDrafts';

afterEach(() => {
  localStorage.clear();
  document.body.innerHTML = '';
});

describe('empty drafts in the Posts list', () => {
  const row = (id: string) =>
    document.querySelector<HTMLElement>(`[data-blank="${id}"]`)!;

  it('shows the one this phone still holds unsent text for', () => {
    document.body.innerHTML =
      '<ul hidden><li data-blank="a" hidden></li><li data-blank="b" hidden></li></ul>' +
      '<p data-no-posts></p>';
    localStorage.setItem('post-draft:a', '{}');

    init();

    expect(document.querySelector('ul')!.hidden).toBe(false);
    expect(row('a').hidden).toBe(false);
    expect(row('b').hidden).toBe(true);
    expect(document.querySelector<HTMLElement>('[data-no-posts]')!.hidden).toBe(
      true
    );
  });

  it('leaves them hidden where storage is closed', () => {
    document.body.innerHTML = '<ul><li data-blank="a" hidden></li></ul>';

    init(() => {
      throw new Error('closed');
    });

    expect(row('a').hidden).toBe(true);
  });
});
