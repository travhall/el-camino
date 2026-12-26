import { describe, it, expect, vi } from 'vitest';
import { init } from '../adminHelp';

describe('the ? on an admin screen', () => {
  it('opens the help, and stops after teardown', () => {
    document.body.innerHTML =
      '<button data-help-open>?</button><dialog id="admin-help"></dialog>';
    const dialog = document.querySelector('dialog')!;
    dialog.showModal = vi.fn();
    const button = document.querySelector('button')!;

    const stop = init();
    button.click();
    expect(dialog.showModal).toHaveBeenCalledTimes(1);

    stop();
    button.click();
    expect(dialog.showModal).toHaveBeenCalledTimes(1);
  });

  it('does nothing on a screen with no help', () => {
    document.body.innerHTML = '';
    expect(() => init()()).not.toThrow();
  });
});
