// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NOT_SAVED } from '../adminAutoSave';
import { init } from '../adminInPlace';
import { showToast } from '../adminToast';

vi.mock('../adminToast', () => ({ showToast: vi.fn() }));

const page = (order: string[], end = '') =>
  `<ul data-live="sections">${order
    .map(
      (name) => `<li>${name}<form data-in-place action="/api/x">
        <input type="hidden" name="slug" value="${name}" />
        <button aria-label="Move ${name} up" ${name === end ? 'aria-disabled="true"' : ''}></button>
      </form></li>`
    )
    .join('')}</ul>`;
const shown = () =>
  [...document.querySelectorAll('li')].map((li) => li.textContent!.trim());
const press = (name: string) => {
  const button = document.querySelector<HTMLElement>(
    `[aria-label="Move ${name} up"]`
  )!;
  button.focus();
  button
    .closest('form')!
    .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
};
const answers = (html: string, ok = true) => {
  const fetch = vi.fn<(url: string, init: RequestInit) => Promise<unknown>>(
    async () => ({
      ok,
      status: ok ? 200 : 500,
      url: '/admin/login',
      text: async () => html,
    })
  );
  vi.stubGlobal('fetch', fetch);
  return fetch;
};

const go = vi.fn();
let stop: () => void;
beforeEach(() => {
  document.body.innerHTML = page(['a', 'b'], 'a');
  stop = init(document, { go });
});
afterEach(() => {
  stop();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe('adminInPlace', () => {
  it('redraws the list and keeps the focus on the same button', async () => {
    const fetch = answers(page(['b', 'a'], 'b'));
    press('b');
    await vi.waitFor(() => expect(shown()).toEqual(['b', 'a']));
    expect((fetch.mock.calls[0][1].body as FormData).get('slug')).toBe('b');
    expect(document.activeElement?.getAttribute('aria-label')).toBe(
      'Move b up'
    );
  });

  it('sends nothing for a button that is off', async () => {
    const fetch = answers('');
    press('a');
    await Promise.resolve();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('says when it was refused, or not saved', async () => {
    answers(`<p data-flash="danger"> Gone. </p>${page(['b'])}`);
    press('b');
    await vi.waitFor(() =>
      expect(showToast).toHaveBeenCalledWith({ message: 'Gone.' }, document)
    );

    vi.spyOn(console, 'error').mockImplementationOnce(() => {});
    answers('', false);
    press('b');
    await vi.waitFor(() =>
      expect(showToast).toHaveBeenCalledWith({ message: NOT_SAVED }, document)
    );
    expect(shown()).toEqual(['b']);
  });

  it('goes to the page it got when that is another one', async () => {
    answers('<form>Sign in</form>');
    press('b');
    await vi.waitFor(() => expect(go).toHaveBeenCalledWith('/admin/login'));
  });
});
