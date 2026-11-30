// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { init, MENU_TOGGLE_ID, MENU_PANEL_ID } from '../adminMenu';

function mount() {
  document.body.innerHTML = `
    <header>
      <button id="${MENU_TOGGLE_ID}" aria-expanded="false" aria-controls="${MENU_PANEL_ID}">Menu</button>
      <nav id="${MENU_PANEL_ID}" class="hidden lg:flex"><a id="first" href="/admin">Today</a></nav>
    </header>
    <main><button id="outside">Outside</button></main>`;
  return {
    toggle: document.getElementById(MENU_TOGGLE_ID) as HTMLButtonElement,
    panel: document.getElementById(MENU_PANEL_ID) as HTMLElement,
    outside: document.getElementById('outside') as HTMLButtonElement,
    first: document.getElementById('first') as HTMLAnchorElement,
  };
}

describe('adminMenu', () => {
  let teardown: () => void;

  beforeEach(() => {
    teardown = () => {};
  });
  afterEach(() => {
    teardown();
    document.body.innerHTML = '';
  });

  it('is closed until the button is pressed', () => {
    const { toggle, panel } = mount();
    teardown = init();
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(panel.classList.contains('hidden')).toBe(true);
  });

  it('opens and closes with the button', () => {
    const { toggle, panel } = mount();
    teardown = init();

    toggle.click();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(panel.classList.contains('hidden')).toBe(false);

    toggle.click();
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(panel.classList.contains('hidden')).toBe(true);
  });

  it('closes on Escape and gives focus back to the button', () => {
    const { toggle, panel, first } = mount();
    teardown = init();
    toggle.click();
    first.focus();

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(panel.classList.contains('hidden')).toBe(true);
    expect(document.activeElement).toBe(toggle);
  });

  it('ignores Escape while closed and other keys while open', () => {
    const { toggle, outside } = mount();
    teardown = init();
    outside.focus();

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(document.activeElement).toBe(outside);

    toggle.click();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
  });

  it('closes on a click outside, not on a click inside', () => {
    const { toggle, outside, first } = mount();
    teardown = init();
    toggle.click();

    first.addEventListener('click', (e) => e.preventDefault());
    first.click();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');

    outside.click();
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
  });

  it('does nothing when the markup is missing', () => {
    document.body.innerHTML = '<p>no menu</p>';
    expect(() => init()()).not.toThrow();
  });

  it('stops listening after teardown', () => {
    const { toggle, panel } = mount();
    init()();
    toggle.click();
    // The button's own handler is gone too: it stays closed.
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(panel.classList.contains('hidden')).toBe(true);
  });
});
