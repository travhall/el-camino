/**
 * A failed email on Today's to-do list: Send again, or Mark as handled (which
 * asks first, through adminConfirm). Both run in place against
 * /api/admin/retry-failed-emails.
 */
import { showToast } from '@/scripts/adminToast';
import { explainEmailError } from '@/lib/email/failedEmailDisplay';

const ENDPOINT = '/api/admin/retry-failed-emails';

type Action = 'retry' | 'discard';

export function init(doc: Document = document): () => void {
  const list = doc.getElementById('todo-list');
  if (!list) return () => {};

  const done = (row: HTMLElement, message: string) => {
    row.remove();
    showToast({ message }, doc);
    // Only there when every source loaded, so "nothing waiting" stays true.
    const empty = doc.getElementById('todo-empty');
    if (empty && !list.querySelector('[data-todo-row]')) empty.hidden = false;
  };

  async function run(row: HTMLElement, action: Action, clicked: HTMLElement) {
    const orderId = row.dataset.orderId;
    if (!orderId) return;
    const who = row.dataset.customer || 'the customer';
    const error = row.querySelector<HTMLElement>('[data-email-error]');
    const buttons = row.querySelectorAll<HTMLButtonElement>(
      'button[data-email-action]'
    );
    const label = clicked.textContent;

    buttons.forEach((b) => (b.disabled = true));
    clicked.textContent = action === 'retry' ? 'Sending…' : 'Clearing…';
    error?.classList.add('hidden');

    let problem: string;
    try {
      const res = await fetch(ENDPOINT, {
        method: action === 'retry' ? 'POST' : 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok && body.success) {
        done(
          row,
          action === 'retry'
            ? `Email sent to ${who}.`
            : `Marked as handled for ${who}.`
        );
        return;
      }
      // A stale tab, or another person got there first.
      if (res.status === 404) {
        done(row, `${who}’s email was already dealt with.`);
        return;
      }
      problem =
        action === 'retry'
          ? explainEmailError(typeof body.error === 'string' ? body.error : '')
          : 'That could not be cleared. Refresh and try again.';
    } catch {
      problem =
        'Could not reach the server. Check your connection and try again.';
    }

    if (error) {
      error.textContent = problem;
      error.classList.remove('hidden');
    }
    buttons.forEach((b) => (b.disabled = false));
    clicked.textContent = label;
  }

  const onClick = (event: Event) => {
    const button = (event.target as Element).closest<HTMLButtonElement>(
      'button[data-email-action]'
    );
    const row = button?.closest<HTMLElement>('[data-todo-row]');
    if (!button || !row || button.disabled) return;
    run(
      row,
      button.dataset.emailAction === 'retry' ? 'retry' : 'discard',
      button
    );
  };

  list.addEventListener('click', onClick);
  return () => list.removeEventListener('click', onClick);
}
