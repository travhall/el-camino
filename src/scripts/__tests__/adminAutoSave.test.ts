import { describe, it, expect, vi } from 'vitest';
import { init } from '../adminAutoSave';

describe('adminAutoSave', () => {
  it('hides Save and submits when the switch is flipped', () => {
    document.body.innerHTML = `<form data-autosave>
      <input type="checkbox" /><button data-autosave-button>Save</button>
    </form>`;
    const form = document.querySelector('form')!;
    form.requestSubmit = vi.fn();
    const stop = init(document);
    expect(document.querySelector('button')!.hidden).toBe(true);
    document
      .querySelector('input')!
      .dispatchEvent(new Event('change', { bubbles: true }));
    expect(form.requestSubmit).toHaveBeenCalledTimes(1);
    stop();
  });
});
