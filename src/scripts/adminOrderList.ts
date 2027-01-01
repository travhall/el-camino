/**
 * The admin order lists (plans 246, 264): To ship, Pick up and Done share this
 * one script. It does what each page used to do for itself (search, sort, a type
 * filter, the count, "no results", copy, carrier-from-tracking) and runs the
 * order actions in place, so Tyler keeps his search, sort and scroll position
 * and the list shrinks as he works through it.
 *
 * Actions are plain forms (`form[data-order-action]`) or, for the pick up
 * email, a button (`[data-order-reminder]`). With JavaScript they are sent with `fetch`
 * asking for JSON; without it a form still posts and redirects to a banner. The
 * plan 243 confirm dialog (adminConfirm) sits in front of each: it holds the
 * action back and replays it once confirmed, and this script only ever sees the
 * confirmed one.
 *
 * Hoisted module, no inline script (see the CSP note in CLAUDE.md).
 */
import { detectCarrier } from '@/lib/admin/carrier';
import { matchesContact } from '@/lib/admin/contactSearch';
import { pickupButton, type PickupEmailKind } from '@/lib/admin/pickupEmail';
import { buttonClasses, flashClasses } from '@/lib/admin/ui';
import { ORDERS_CHANGED } from './adminBadge';
import { showToast } from './adminToast';
import { unlockForm } from './adminConfirm';
import { init as initCopy } from './adminCopy';

/** `email` is the pick up email, ready or reminder. */
export type OrderAction = 'shipped' | 'pickedup' | 'hide' | 'email';

export interface ActionContext {
  name: string;
  short: string;
}

/** What the order routes answer when asked for JSON. */
export interface ActionBody {
  ok?: boolean;
  message?: string;
  error?: string;
  emailSent?: boolean;
  /**
   * Pick up email: which one went, when each went in words, the mark for the
   * closed row, and whether that was remembered. An "already told" refusal
   * carries the times too.
   */
  kind?: PickupEmailKind;
  readyOn?: string;
  remindedOn?: string;
  tag?: string;
  saved?: boolean;
}

export interface ActionOutcome {
  message: string;
  /** Take the row off the list: the order has left it. */
  removeCard: boolean;
  durationMs: number;
}

const who = (ctx: ActionContext) => `${ctx.name}, #${ctx.short}`;

/** The confirmation Tyler sees, naming the customer and the order. */
export function describeSuccess(
  action: OrderAction,
  ctx: ActionContext,
  body: ActionBody | null
): ActionOutcome {
  switch (action) {
    case 'shipped':
      // The order IS shipped even when only the email failed.
      if (body?.emailSent === false) {
        return {
          message: `Marked shipped: ${who(ctx)}. ${body.message ?? "The customer's email did not send."}`,
          removeCard: true,
          durationMs: 12000,
        };
      }
      return {
        message: `Marked shipped: ${who(ctx)}. Email sent.`,
        removeCard: true,
        durationMs: 6000,
      };
    case 'pickedup':
      return {
        message: `Marked picked up: ${who(ctx)}. No email sent.`,
        removeCard: true,
        durationMs: 6000,
      };
    case 'hide':
      return {
        message: `Hidden: ${who(ctx)}. Show it again from Done → Hidden orders.`,
        removeCard: true,
        durationMs: 8000,
      };
    case 'email': {
      const sent = `${body?.kind === 'reminder' ? 'Reminder' : 'Ready email'} sent to ${who(ctx)}.`;
      if (body?.saved === false) {
        return {
          message: `${sent} The mark on this row will be gone after a reload.`,
          removeCard: false,
          durationMs: 12000,
        };
      }
      return { message: sent, removeCard: false, durationMs: 5000 };
    }
  }
}

/** Why it failed, in words. Never the raw response. */
export function failureMessage(
  body: ActionBody | null,
  status: number
): string {
  if (body?.message) return body.message;
  if (status === 401) return 'You are signed out. Reload the page and sign in.';
  return 'Something went wrong. Nothing was changed on this card; try again.';
}

export function nounFor(count: number, one: string, many: string): string {
  return count === 1 ? one : many;
}

const SORT_LABELS = { oldest: 'Oldest first', newest: 'Newest first' };
type SortKey = keyof typeof SORT_LABELS;

export function sortRows(rows: HTMLElement[], key: string): HTMLElement[] {
  const date = (r: HTMLElement) => r.dataset.date ?? '';
  if (key !== 'oldest' && key !== 'newest') return [...rows];
  const direction = key === 'oldest' ? 1 : -1;
  return [...rows].sort((a, b) => direction * date(a).localeCompare(date(b)));
}

export function rowMatches(
  row: HTMLElement,
  query: string,
  type: string
): boolean {
  const q = query.toLowerCase().trim().replace(/^#/, '');
  const matchesText =
    !q ||
    (row.dataset.customer ?? '').includes(q) ||
    (row.dataset.orderId ?? '').includes(q) ||
    (row.dataset.items ?? '').includes(q) ||
    matchesContact(q, row.dataset.email ?? '', row.dataset.phone ?? '');
  const matchesType = !type || type === 'all' || row.dataset.type === type;
  return matchesText && matchesType;
}

export function init(doc: Document = document): () => void {
  const win = doc.defaultView!;
  const searchEl = doc.getElementById(
    'order-search'
  ) as HTMLInputElement | null;
  const sortEl = doc.getElementById('order-sort');
  const typeEl = doc.getElementById('order-type');
  const list = doc.getElementById('orders-list');
  const countEl = doc.getElementById('order-count');
  const nounEl = doc.getElementById('order-noun');
  const noResults = doc.getElementById('no-results');
  const body = doc.getElementById('orders-body');
  const empty = doc.getElementById('orders-empty');

  const cleanups: (() => void)[] = [initCopy(doc)];
  const timers: ReturnType<typeof setTimeout>[] = [];

  const rows = () =>
    list ? [...list.querySelectorAll<HTMLElement>('.order-row')] : [];

  function applyFilters() {
    const query = searchEl?.value ?? '';
    const type =
      typeEl?.querySelector<HTMLElement>('[aria-pressed="true"]')?.dataset
        .typeFilter ?? 'all';
    let visible = 0;
    for (const row of rows()) {
      const show = rowMatches(row, query, type);
      row.style.display = show ? '' : 'none';
      if (show) visible++;
    }
    if (countEl) countEl.textContent = String(visible);
    if (nounEl) {
      nounEl.textContent = nounFor(
        visible,
        nounEl.dataset.one ?? '',
        nounEl.dataset.many ?? ''
      );
    }
    noResults?.classList.toggle('hidden', visible > 0 || rows().length === 0);
    offerSearchAll(query.trim());
    fillAddresses();
  }

  /** "Copy addresses" takes the rows still showing, in their order. */
  function fillAddresses() {
    const button = doc.querySelector<HTMLElement>('[data-copy-addresses]');
    if (!button) return;
    const text = rows()
      .filter((r) => r.style.display !== 'none' && r.dataset.address)
      .map((r) => `${r.dataset.name}\n${r.dataset.address}`)
      .join('\n\n');
    button.dataset.copy = text;
    button.hidden = !text;
  }

  // Typing filters this list only, so "no match" must not read as "no order"
  function offerSearchAll(query: string) {
    const link =
      noResults?.querySelector<HTMLAnchorElement>('[data-search-all]');
    if (!link) return;
    link.hidden = !query;
    link.href = `/admin/orders/search?q=${encodeURIComponent(query)}`;
    link.textContent = `Search all orders for “${query}”`;
  }

  /** Stays until the page is left: the toast is gone before it is read. */
  function warnNotEmailed(ctx: ActionContext) {
    const notice = doc.createElement('div');
    notice.setAttribute('role', 'alert');
    notice.className = flashClasses('danger');
    notice.textContent = `${who(ctx)} is marked shipped, but the customer's email did not send. `;
    const link = doc.createElement('a');
    link.href = '/admin';
    link.className = 'font-semibold underline';
    link.textContent = 'Send it again from Today';
    notice.append(link);
    (doc.querySelector('main') ?? doc.body).prepend(notice);
  }

  // One button: it names the order in use and flips to the other.
  const onSort = () => {
    if (!list || !sortEl) return;
    const next: SortKey =
      sortEl.dataset.sort === 'oldest' ? 'newest' : 'oldest';
    sortEl.dataset.sort = next;
    const label = sortEl.querySelector('[data-sort-label]');
    if (label) label.textContent = SORT_LABELS[next];
    for (const row of sortRows(rows(), next)) list.appendChild(row);
    applyFilters();
  };

  const onType = (event: Event) => {
    const target = event.target;
    if (!(target instanceof win.Element)) return;
    const chosen = target.closest('[data-type-filter]');
    if (!chosen) return;
    for (const chip of typeEl?.querySelectorAll('[data-type-filter]') ?? []) {
      chip.setAttribute('aria-pressed', String(chip === chosen));
    }
    applyFilters();
  };

  /** Put a hidden order back where it was. */
  async function unhide(
    row: HTMLElement,
    parent: Node,
    next: Node | null,
    ctx: ActionContext
  ) {
    const payload = new FormData();
    payload.append('orderId', row.id.replace(/^order-/, ''));
    try {
      const res = await win.fetch('/api/admin/undismiss-order', {
        method: 'POST',
        body: payload,
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
    } catch (err) {
      console.error('[admin] Could not show the order again:', err);
      showToast(
        {
          message: `${who(ctx)} is still hidden. Show it again from Done → Hidden orders.`,
          durationMs: 12000,
        },
        doc
      );
      return;
    }
    (row as HTMLDetailsElement).open = false;
    row.style.opacity = '';
    parent.insertBefore(row, next?.parentNode === parent ? next : null);
    body?.classList.remove('hidden');
    empty?.classList.add('hidden');
    const nothing = doc.getElementById('todo-empty');
    if (nothing) nothing.hidden = true;
    document.dispatchEvent(new CustomEvent(ORDERS_CHANGED));
    applyFilters();
    row.querySelector('summary')?.focus({ preventScroll: true });
  }

  function removeCard(row: HTMLElement, shipped = false) {
    row.style.transition = 'opacity 0.25s ease';
    row.style.opacity = '0';
    timers.push(
      setTimeout(() => {
        // Keyboard and screen reader users carry on from the next order
        const held =
          row.contains(doc.activeElement) || doc.activeElement === doc.body;
        const near = [row.nextElementSibling, row.previousElementSibling].find(
          (el) => el?.matches('.order-row')
        );
        row.remove();
        if (held) {
          // Beside the list, a packing run carries on in the next tracking box
          const beside =
            shipped &&
            list?.classList.contains('has-pane') &&
            win.matchMedia('(min-width: 48rem)').matches;
          if (beside && near) (near as HTMLDetailsElement).open = true;
          const field = beside
            ? near?.querySelector<HTMLElement>('[name="trackingNumber"]')
            : null;
          (field ?? near?.querySelector('summary'))?.focus({
            preventScroll: true,
          });
        }
        document.dispatchEvent(new CustomEvent(ORDERS_CHANGED));
        applyFilters();
        const nothing = doc.getElementById('todo-empty');
        if (nothing && !doc.querySelector('[data-todo-row]')) {
          nothing.hidden = false;
        }
        if (rows().length === 0) {
          body?.classList.add('hidden');
          empty?.classList.remove('hidden');
        }
      }, 250)
    );
  }

  function showError(row: HTMLElement | null, message: string) {
    const slot = row?.querySelector<HTMLElement>('[data-order-error]');
    if (!slot) return;
    slot.textContent = message;
    slot.classList.remove('hidden');
  }

  function clearError(row: HTMLElement | null) {
    const slot = row?.querySelector<HTMLElement>('[data-order-error]');
    if (!slot) return;
    slot.textContent = '';
    slot.classList.add('hidden');
  }

  /** The same marks the server draws after a send, without a reload. */
  function markTold(row: HTMLElement, body: ActionBody) {
    const email = pickupButton({
      name: row.dataset.name ?? 'this customer',
      short: row.dataset.short ?? '',
      readyOn: body.readyOn,
      remindedOn: body.remindedOn,
    });
    const tag = row.querySelector<HTMLElement>('[data-ready-tag]');
    if (tag && body.tag) {
      tag.textContent = body.tag;
      tag.hidden = false;
    }
    const line = row.querySelector<HTMLElement>('[data-ready-sent]');
    if (line) {
      line.textContent = email.line;
      line.hidden = !email.line;
    }
    const button = row.querySelector<HTMLElement>('[data-order-reminder]');
    if (button) {
      // Told, so the next step is handing it over
      button.className = buttonClasses({
        variant: 'secondary',
        fullWidth: true,
      });
      const done = row.querySelector<HTMLElement>('[data-order-pickedup]');
      if (done) done.className = buttonClasses({ fullWidth: true });
      button.dataset.kind = email.kind;
      button.dataset.confirm = email.confirm;
      button.dataset.confirmAction = email.label;
      button.setAttribute('aria-label', email.ariaLabel);
      button.textContent = email.label;
    }
  }

  async function run(
    action: OrderAction,
    url: string,
    payload: FormData,
    row: HTMLElement | null,
    release: () => void
  ) {
    const ctx: ActionContext = {
      name: row?.dataset.name ?? 'this customer',
      short: row?.dataset.short ?? '',
    };
    clearError(row);
    row?.setAttribute('aria-busy', 'true');
    try {
      const res = await win.fetch(url, {
        method: 'POST',
        body: payload,
        headers: { Accept: 'application/json' },
      });
      const json = (await res.json().catch(() => null)) as ActionBody | null;
      if (!res.ok || json?.ok === false) {
        showError(row, failureMessage(json, res.status));
        release();
        // Sent from somewhere else since the page loaded: catch the row up
        if (action === 'email' && row && json?.readyOn) markTold(row, json);
        return;
      }
      const outcome = describeSuccess(action, ctx, json);
      // Where it stood, for Undo
      const parent = row?.parentNode;
      const next = row?.nextSibling ?? null;
      showToast(
        {
          message: outcome.message,
          durationMs: outcome.durationMs,
          ...(action === 'hide' && row && parent
            ? {
                actionLabel: 'Undo',
                onAction: () => {
                  release();
                  void unhide(row, parent, next, ctx);
                },
              }
            : {}),
        },
        doc
      );
      if (action === 'shipped' && json?.emailSent === false)
        warnNotEmailed(ctx);
      if (outcome.removeCard && row) removeCard(row, action === 'shipped');
      else {
        release();
        // After release, which puts the old label back
        if (action === 'email' && row && json?.readyOn) markTold(row, json);
      }
    } catch {
      showError(
        row,
        'Could not reach the server. Check your connection and try again.'
      );
      release();
    } finally {
      row?.removeAttribute('aria-busy');
    }
  }

  const onSubmit = (event: Event) => {
    const form = event.target;
    if (!(form instanceof win.HTMLFormElement)) return;
    const action = form.dataset.orderAction as OrderAction | undefined;
    if (!action) return;
    event.preventDefault();
    const button = form.querySelector<HTMLButtonElement>(
      'button:not([type="button"])'
    );
    const label = button?.textContent ?? '';
    // Hide asks nothing first, so stop the second click here
    if (action === 'hide' && button) button.disabled = true;
    const pending = action === 'hide' ? 'Hiding…' : 'Saving…';
    if (button)
      button.textContent = action === 'shipped' ? 'Sending…' : pending;
    void run(
      action,
      form.action,
      new FormData(form),
      form.closest<HTMLElement>('.order-row'),
      () => {
        unlockForm(form);
        if (action === 'hide' && button) button.disabled = false;
        if (button) button.textContent = label;
      }
    );
  };

  const onClick = (event: Event) => {
    const target = event.target;
    if (!(target instanceof win.Element)) return;
    const button = target.closest<HTMLButtonElement>('[data-order-reminder]');
    if (!button || button.disabled) return;
    const payload = new FormData();
    payload.append('orderId', button.dataset.orderId ?? '');
    payload.append('kind', button.dataset.kind ?? 'ready');
    const label = button.textContent;
    button.disabled = true;
    button.textContent = 'Sending…';
    void run(
      'email',
      '/api/admin/send-pickup-reminder',
      payload,
      button.closest<HTMLElement>('.order-row'),
      () => {
        button.disabled = false;
        button.textContent = label;
      }
    );
  };

  // Pick the carrier from the tracking number's shape as it is typed
  const onInput = (event: Event) => {
    const input = event.target;
    if (
      !(input instanceof win.HTMLInputElement) ||
      input.name !== 'trackingNumber'
    )
      return;
    const select = input
      .closest('form')
      ?.querySelector<HTMLSelectElement>("select[name='carrier']");
    const detected = detectCarrier(input.value);
    if (select && detected) select.value = detected;
  };

  fillAddresses();
  if (searchEl) searchEl.addEventListener('input', applyFilters);
  typeEl?.addEventListener('click', onType);
  sortEl?.addEventListener('click', onSort);
  doc.addEventListener('submit', onSubmit);
  doc.addEventListener('click', onClick);
  doc.addEventListener('input', onInput);

  cleanups.push(() => {
    searchEl?.removeEventListener('input', applyFilters);
    typeEl?.removeEventListener('click', onType);
    sortEl?.removeEventListener('click', onSort);
    doc.removeEventListener('submit', onSubmit);
    doc.removeEventListener('click', onClick);
    doc.removeEventListener('input', onInput);
    timers.forEach(clearTimeout);
  });

  return () => cleanups.forEach((fn) => fn());
}
