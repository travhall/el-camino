import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const { showToast } = vi.hoisted(() => ({ showToast: vi.fn() }));
vi.mock('@/scripts/adminToast', () => ({ showToast }));

import { init } from '../adminEmailIssues';

const row = (id: string, who: string) => `
  <details data-todo-row data-order-id="${id}" data-customer="${who}">
    <summary>${who}</summary>
    <p data-email-error class="hidden"></p>
    <button data-email-action="retry">Send again</button>
    <button data-email-action="discard">Mark as handled</button>
  </details>`;

const $ = <T extends HTMLElement>(selector: string) =>
  document.querySelector<T>(selector)!;
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));
const answer = (status: number, body: object) =>
  new Response(JSON.stringify(body), { status });

let teardown: () => void;
const fetchMock = vi.fn();

function page(rows: string, empty = true) {
  document.body.innerHTML = `<div id="todo-list">${rows}</div>${
    empty ? '<div id="todo-empty" hidden></div>' : ''
  }`;
  teardown = init();
}

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockReset();
  showToast.mockReset();
});
afterEach(() => {
  teardown();
  vi.unstubAllGlobals();
});

const press = async (action: 'retry' | 'discard') => {
  $(`[data-email-action="${action}"]`).click();
  await settled();
  await settled();
};

describe('adminEmailIssues', () => {
  it('sends again, drops the row and says who it went to', async () => {
    fetchMock.mockResolvedValue(answer(200, { success: true }));
    page(row('A', 'Ada'));
    await press('retry');

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/admin/retry-failed-emails',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ orderId: 'A' }),
      })
    );
    expect(document.querySelector('[data-todo-row]')).toBeNull();
    expect(showToast).toHaveBeenCalledWith(
      { message: 'Email sent to Ada.' },
      document
    );
    expect($('#todo-empty').hidden).toBe(false);
  });

  it('marks as handled with a DELETE, and keeps "nothing waiting" off while rows remain', async () => {
    fetchMock.mockResolvedValue(answer(200, { success: true }));
    page(row('A', 'Ada') + '<div data-todo-row>Ship to Pat</div>');
    await press('discard');

    expect(fetchMock.mock.calls[0][1].method).toBe('DELETE');
    expect(showToast).toHaveBeenCalledWith(
      { message: 'Marked as handled for Ada.' },
      document
    );
    expect($('#todo-empty').hidden).toBe(true);
  });

  it('keeps the row and says why in plain words when it fails again', async () => {
    fetchMock.mockResolvedValue(
      answer(500, {
        success: false,
        error: 'Resend failed: Invalid `to` field.',
      })
    );
    page(row('A', 'Ada'));
    await press('retry');

    const error = $('[data-email-error]');
    expect(error.classList.contains('hidden')).toBe(false);
    expect(error.textContent).toContain("email address isn't valid");
    const button = $<HTMLButtonElement>('[data-email-action="retry"]');
    expect(button.disabled).toBe(false);
    expect(button.textContent).toBe('Send again');
  });

  it('does not offer it again when someone else already dealt with it', async () => {
    fetchMock.mockResolvedValue(answer(404, { error: 'Not found' }));
    page(row('A', 'Ada'));
    await press('retry');

    expect(document.querySelector('[data-todo-row]')).toBeNull();
    expect(showToast).toHaveBeenCalledWith(
      { message: 'Ada’s email was already dealt with.' },
      document
    );
  });

  it('says so when the server cannot be reached', async () => {
    fetchMock.mockRejectedValue(new Error('offline'));
    page(row('A', 'Ada'), false);
    await press('discard');

    expect($('[data-email-error]').textContent).toContain(
      'Could not reach the server'
    );
  });

  it('cannot be sent twice by a double tap', async () => {
    let finish!: (r: Response) => void;
    fetchMock.mockReturnValue(new Promise((r) => (finish = r)));
    page(row('A', 'Ada'));
    const button = $<HTMLButtonElement>('[data-email-action="retry"]');
    button.click();
    button.click();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(button.textContent).toBe('Sending…');
    finish(answer(200, { success: true }));
    await settled();
  });
});
