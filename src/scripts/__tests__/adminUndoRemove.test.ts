// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../adminToast', () => ({ showToast: vi.fn() }));

import { init } from '../adminUndoRemove';
import { showToast } from '../adminToast';

const row = (id: string) => `
  <li data-undo-row="${id}">
    <form method="POST" action="/api/admin/shop-status"
          data-undo-remove="${id}" data-undo-restore="restore-holiday">
      <input type="hidden" name="action" value="remove-holiday" />
      <input type="hidden" name="id" value="${id}" />
      <button type="submit">Remove</button>
    </form>
  </li>`;

const PAGE = `
  <span data-show-if-any="#list"><b data-count-of="#list">2</b> upcoming</span>
  <p data-show-if-empty="#list" hidden>Nothing</p>
  <ul id="list">${row('a')}${row('b')}</ul>
  <select><option data-taken-by="a" data-label="A" disabled>A (added)</option></select>`;

const removed = { id: 'a', label: 'Easter', date: '2027-03-28' };
const ok = (body: object) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
const ids = () =>
  [...document.querySelectorAll('[data-undo-row]')].map((el) =>
    el.getAttribute('data-undo-row')
  );
const press = (id: string) =>
  document
    .querySelector(`[data-undo-row="${id}"] form`)!
    .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
const undo = () => vi.mocked(showToast).mock.lastCall![0].onAction!();
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const option = () => document.querySelector('option')!;
const $ = (sel: string) => document.querySelector(sel) as HTMLElement;

describe('adminUndoRemove', () => {
  let teardown: () => void;
  const fetchMock = vi.fn();
  const onSaved = vi.fn();
  const sent = (call: number) =>
    Object.fromEntries(fetchMock.mock.calls[call][1].body as FormData);

  beforeEach(() => {
    vi.clearAllMocks();
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    document.body.innerHTML = PAGE;
    teardown = init({ onSaved });
  });
  afterEach(() => {
    teardown();
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
  });

  it('removes in place, without leaving the page, and offers Undo', async () => {
    fetchMock.mockResolvedValue(ok({ ok: true, removed }));
    const stayed = !press('a');
    expect(stayed).toBe(true);
    expect(ids()).toEqual(['b']);
    await flush();
    expect(fetchMock.mock.calls[0][0]).toBe('/api/admin/shop-status');
    expect(fetchMock.mock.calls[0][1].headers.Accept).toBe('application/json');
    expect(sent(0)).toEqual({ action: 'remove-holiday', id: 'a' });
    expect(showToast).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'Removed a', actionLabel: 'Undo' })
    );
    expect(onSaved).toHaveBeenCalledTimes(1);
  });

  it('keeps counts, empty states and taken options true', async () => {
    fetchMock.mockResolvedValue(ok({ ok: true, removed }));
    press('a');
    expect($('[data-count-of]').textContent).toBe('1');
    expect(option().disabled).toBe(false);
    expect(option().textContent).toBe('A');
    press('b');
    expect($('[data-show-if-empty]').hidden).toBe(false);
    expect($('[data-show-if-any]').hidden).toBe(true);
  });

  it('Undo sends the removed item back and returns the row to its place', async () => {
    fetchMock.mockResolvedValueOnce(ok({ ok: true, removed }));
    press('a');
    await flush();
    fetchMock.mockResolvedValueOnce(ok({ ok: true }));
    undo();
    await flush();
    expect(sent(1)).toEqual({ action: 'restore-holiday', ...removed });
    expect(ids()).toEqual(['a', 'b']);
    expect($('[data-count-of]').textContent).toBe('2');
    expect(option().disabled).toBe(true);
    expect(option().textContent).toBe('A (added)');
  });

  it('puts the row back and says so when the removal fails', async () => {
    fetchMock.mockResolvedValue(new Response('no', { status: 500 }));
    press('a');
    await flush();
    expect(ids()).toEqual(['a', 'b']);
    expect(showToast).toHaveBeenCalledWith({
      message: 'Could not remove a. Try again.',
    });
    expect(onSaved).not.toHaveBeenCalled();
  });

  it('says so when Undo fails, and leaves the row out', async () => {
    fetchMock.mockResolvedValueOnce(ok({ ok: true, removed }));
    press('a');
    await flush();
    fetchMock.mockRejectedValueOnce(new Error('offline'));
    undo();
    await flush();
    expect(ids()).toEqual(['b']);
    expect(showToast).toHaveBeenLastCalledWith({
      message: 'Could not put a back. Reload the page to check.',
    });
  });

  it('sends one removal at a time, so neither undoes the other', async () => {
    let finish!: (res: Response) => void;
    fetchMock.mockReturnValueOnce(
      new Promise<Response>((resolve) => (finish = resolve))
    );
    fetchMock.mockResolvedValueOnce(ok({ ok: true, removed }));
    press('a');
    press('b');
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    finish(ok({ ok: true, removed }));
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
