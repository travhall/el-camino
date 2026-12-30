// @vitest-environment happy-dom
import { describe, it, expect, beforeEach } from 'vitest';
import { init } from '../rowMenu';

const menu = () => `<details data-row-menu><summary>⋯</summary>
  <button type="button">do</button></details>`;

describe('the menu on a row', () => {
  let menus: HTMLDetailsElement[];

  beforeEach(() => {
    document.body.innerHTML = `${menu()}${menu()}<p>elsewhere</p>`;
    init();
    menus = [...document.querySelectorAll('details')];
    menus[0].open = true;
  });

  it('closes on a press elsewhere, and not on one inside it', () => {
    menus[0].querySelector('button')!.click();
    expect(menus[0].open).toBe(true);

    document.querySelector('p')!.click();
    expect(menus[0].open).toBe(false);
  });

  it('closes on Escape and hands focus back', () => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

    expect(menus[0].open).toBe(false);
    expect(document.activeElement).toBe(menus[0].querySelector('summary'));
  });
});
