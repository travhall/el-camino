// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { init, swapLive, NOT_SAVED } from '../adminAutoSave';
import { showToast } from '../adminToast';

vi.mock('../adminToast', () => ({ showToast: vi.fn() }));

const page = (checked: boolean, typed = 'Saved words') => `
  <div data-live="site">
    <form data-autosave action="/api/admin/sale-visibility">
      <input type="checkbox" name="on" aria-label="Sale" ${checked ? 'checked' : ''} />
      <button data-autosave-button>Save</button>
    </form>
    <form data-keep="Banner"><input type="text" name="text" value="${typed}" /></form>
  </div>`;

const box = () => document.querySelector<HTMLInputElement>('[name="on"]')!;
const flip = () => {
  box().checked = !box().checked;
  box().dispatchEvent(new Event('change', { bubbles: true }));
};
const answer = (html: string) => ({
  ok: true,
  url: '/admin?saved=sale',
  text: async () => html,
});

const go = vi.fn();
let stop: () => void;

beforeEach(() => {
  document.body.innerHTML = page(false);
  stop = init(document, { go });
});

afterEach(() => {
  stop();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe('adminAutoSave', () => {
  it('hides Save', () => {
    expect(document.querySelector('button')!.hidden).toBe(true);
  });

  it('saves in place, redraws the block and says what happened', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(
        answer(`<p data-flash="success"> Sale link is on. </p>${page(true)}`)
      );
    vi.stubGlobal('fetch', fetch);
    const before = box();
    flip();

    await vi.waitFor(() =>
      expect(showToast).toHaveBeenCalledWith(
        { message: 'Sale link is on.' },
        document
      )
    );
    expect(fetch.mock.calls[0][0]).toBe('/api/admin/sale-visibility');
    expect(box()).not.toBe(before);
    expect(box().checked).toBe(true);
    expect(document.querySelector('button')!.hidden).toBe(true);
    expect(go).not.toHaveBeenCalled();
  });

  it('puts the switch back when the save fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    flip();

    await vi.waitFor(() =>
      expect(showToast).toHaveBeenCalledWith({ message: NOT_SAVED }, document)
    );
    expect(box().checked).toBe(false);
  });

  it('goes where the answer is when it is another page', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(answer('<p>Sign in</p>')));
    flip();
    await vi.waitFor(() =>
      expect(go).toHaveBeenCalledWith('/admin?saved=sale')
    );
  });

  it('keeps what is typed in another form of the block', () => {
    const text = document.querySelector<HTMLInputElement>('[name="text"]')!;
    text.value = 'Half written';
    expect(swapLive(page(true, 'From the server'), document)).toBe(true);
    expect(
      document.querySelector<HTMLInputElement>('[name="text"]')!.value
    ).toBe('Half written');
  });
});
