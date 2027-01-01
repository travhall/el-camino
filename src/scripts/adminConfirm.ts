// src/scripts/adminConfirm.ts
//
// Ask before an admin click that emails a customer or changes a Square order,
// and stop a double click from doing it twice (plan 243).
//
// Opt in with data attributes; nothing else on the page is touched:
//
//   <form data-confirm="Mark Ada's order #AB12CD34 shipped and email the customer?"
//         data-confirm-action="Mark as shipped"
//         data-confirm-warn-if-empty="trackingNumber"
//         data-confirm-warning="No tracking number. The email will not include tracking.">
//
//   <button type="button" data-confirm="Email Pat a reminder?" ...>   (fetch buttons)
//
//   <button type="submit" name="notify" data-confirm="...">  (one of a form's
//                                          submit buttons asks, the others not)
//
// The question is the page-wide native <dialog id="admin-confirm"> in
// AdminLayout.astro: focus is trapped and Escape cancels by the platform, and
// Cancel has initial focus. Without JavaScript a form simply submits, as before.
//
// This is a hoisted module (an external file under `script-src 'self'`), not an
// inline script: see the CSP nonce note in CLAUDE.md. Admin does not use the
// Astro router, so it runs once per page load; init() is idempotent anyway.

export interface ConfirmData {
  confirm?: string;
  confirmAction?: string;
  confirmWarnIfEmpty?: string;
  confirmWarning?: string;
  /** Set on a shipping form: repeat its tracking number and carrier. */
  confirmTracking?: string;
  /** Offer a banner message, starting with these words (Close for today). */
  confirmNotice?: string;
}

export interface Tracking {
  number: string;
  carrier: string;
}

export interface ConfirmSpec {
  message: string;
  warning: string | null;
  actionLabel: string;
  notice?: string;
}

/**
 * Work out what to ask. `watchedValue` is the live value of the field named by
 * data-confirm-warn-if-empty (the caller reads it at click time, so typing a
 * tracking number removes the warning).
 */
export function buildConfirmSpec(
  data: ConfirmData,
  watchedValue: string | undefined,
  tracking?: Tracking
): ConfirmSpec | null {
  if (!data.confirm) return null;
  const warn =
    !!data.confirmWarnIfEmpty &&
    !!data.confirmWarning &&
    (watchedValue ?? '').trim() === '';
  const number = tracking?.number.trim();
  const sent = number
    ? ` Tracking: ${[tracking!.carrier, number].filter(Boolean).join(' ')}.`
    : '';
  const noCarrier =
    number && !tracking!.carrier
      ? 'No carrier chosen for this tracking number.'
      : null;
  return {
    message: data.confirm + sent,
    warning: warn ? data.confirmWarning! : noCarrier,
    actionLabel: data.confirmAction || 'Confirm',
    ...(data.confirmNotice && { notice: data.confirmNotice }),
  };
}

const LOCKED = 'confirmLocked';

function noticeFields() {
  return {
    block: document.getElementById('admin-confirm-notice'),
    tick: document.getElementById(
      'admin-confirm-announce'
    ) as HTMLInputElement | null,
    words: document.getElementById(
      'admin-confirm-words'
    ) as HTMLTextAreaElement | null,
  };
}

/** Unticked each time: posting a banner is chosen, never assumed. */
function offerNotice(notice: string | undefined): void {
  const { block, tick, words } = noticeFields();
  if (!block || !tick || !words) return;
  block.hidden = !notice;
  tick.checked = false;
  words.value = notice ?? '';
}

/** Put the dialog's answer in the form's hidden fields. */
function keepNotice(form: HTMLFormElement): void {
  const { tick, words } = noticeFields();
  const announce = form.elements.namedItem('announce');
  const notice = form.elements.namedItem('notice');
  if (!tick || !words || !announce || !notice) return;
  (announce as HTMLInputElement).value = tick.checked ? '1' : '';
  (notice as HTMLInputElement).value = words.value;
}

/**
 * Show the dialog and report the answer through `done` (a callback rather than
 * a Promise, so the confirmed action runs in the same task as the click).
 * Falls back to window.confirm if the page has no usable dialog.
 */
function ask(spec: ConfirmSpec, done: (confirmed: boolean) => void): void {
  const dialog = document.getElementById(
    'admin-confirm'
  ) as HTMLDialogElement | null;
  const message = document.getElementById('admin-confirm-message');
  const warning = document.getElementById('admin-confirm-warning');
  const ok = document.getElementById('admin-confirm-ok');
  const cancel = document.getElementById('admin-confirm-cancel');

  if (
    !dialog ||
    !message ||
    !warning ||
    !ok ||
    !cancel ||
    typeof dialog.showModal !== 'function'
  ) {
    done(
      window.confirm([spec.message, spec.warning].filter(Boolean).join('\n\n'))
    );
    return;
  }

  message.textContent = spec.message;
  warning.textContent = spec.warning ?? '';
  warning.classList.toggle('hidden', !spec.warning);
  ok.textContent = spec.actionLabel;
  offerNotice(spec.notice);
  dialog.returnValue = '';

  const onOk = () => dialog.close('confirm');
  const onCancel = () => dialog.close('cancel');
  const onClose = () => {
    ok.removeEventListener('click', onOk);
    cancel.removeEventListener('click', onCancel);
    dialog.removeEventListener('close', onClose);
    // Anything but the confirm button (Cancel, Escape) is a no
    done(dialog.returnValue === 'confirm');
  };
  ok.addEventListener('click', onOk);
  cancel.addEventListener('click', onCancel);
  dialog.addEventListener('close', onClose);
  dialog.showModal();
}

/** Disable a confirmed form's submit buttons so a second click cannot resend. */
function lock(form: HTMLFormElement): void {
  // Next task: the submission already under way has read the form by then.
  setTimeout(() => {
    form
      .querySelectorAll<HTMLButtonElement | HTMLInputElement>(
        'button:not([type="button"]):not([type="reset"]), input[type="submit"]'
      )
      .forEach((button) => {
        button.disabled = true;
        button.dataset[LOCKED] = '1';
      });
  }, 0);
}

/**
 * Give a confirmed form its buttons back. An action that runs in place (plan
 * 246) and fails leaves the card on the page, so its button must work again; a
 * form that navigates away never needs this.
 */
export function unlockForm(form: HTMLFormElement): void {
  form
    .querySelectorAll<HTMLButtonElement | HTMLInputElement>(
      '[data-confirm-locked]'
    )
    .forEach((button) => {
      button.disabled = false;
      delete button.dataset[LOCKED];
    });
}

function unlockAll(): void {
  document
    .querySelectorAll<HTMLButtonElement | HTMLInputElement>(
      `[data-confirm-locked]`
    )
    .forEach((button) => {
      button.disabled = false;
      delete button.dataset[LOCKED];
    });
}

// Set only while a confirmed action is being replayed, so our own listeners
// let exactly that one through.
let replaying: Element | null = null;

function onSubmit(event: Event): void {
  const form = event.target;
  if (!(form instanceof HTMLFormElement)) return;
  const submitter = (event as SubmitEvent).submitter ?? undefined;
  // The button's own question wins over the form's
  const asks = submitter?.hasAttribute('data-confirm') ? submitter : form;
  if (!asks.hasAttribute('data-confirm')) return;

  if (replaying === form) {
    lock(form);
    return;
  }

  const watched = asks.dataset.confirmWarnIfEmpty;
  const field = watched ? form.elements.namedItem(watched) : null;
  const valueOf = (name: string) =>
    (form.elements.namedItem(name) as HTMLInputElement | null)?.value ?? '';
  const spec = buildConfirmSpec(
    asks.dataset,
    field && 'value' in field ? String(field.value) : undefined,
    'confirmTracking' in asks.dataset
      ? { number: valueOf('trackingNumber'), carrier: valueOf('carrier') }
      : undefined
  );
  if (!spec) return;

  event.preventDefault();
  event.stopImmediatePropagation();

  ask(spec, (confirmed) => {
    if (!confirmed) return;
    if (spec.notice) keepNotice(form);
    replaying = form;
    try {
      form.requestSubmit(submitter as HTMLElement | undefined);
    } catch {
      form.requestSubmit();
    } finally {
      replaying = null;
    }
  });
}

function onClick(event: Event): void {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const button = target.closest<HTMLButtonElement>('button[data-confirm]');
  if (!button || button.type !== 'button') return;

  if (replaying === button) return;

  const spec = buildConfirmSpec(button.dataset, undefined);
  if (!spec) return;

  event.preventDefault();
  event.stopImmediatePropagation();

  ask(spec, (confirmed) => {
    if (!confirmed) return;
    replaying = button;
    try {
      button.click();
    } finally {
      replaying = null;
    }
  });
}

function onPageShow(event: Event): void {
  // Back/forward cache restores the page with its buttons still locked
  if ((event as PageTransitionEvent).persisted) unlockAll();
}

let initialized = false;

/** Bind the page-wide listeners. Returns a function that undoes it (tests). */
export function init(): () => void {
  if (initialized) return () => {};
  initialized = true;
  // Capture phase, on document: runs before any listener the page's own script
  // put on the form or button, so a held-back action never reaches it.
  document.addEventListener('submit', onSubmit, true);
  document.addEventListener('click', onClick, true);
  window.addEventListener('pageshow', onPageShow);
  return () => {
    document.removeEventListener('submit', onSubmit, true);
    document.removeEventListener('click', onClick, true);
    window.removeEventListener('pageshow', onPageShow);
    initialized = false;
    replaying = null;
  };
}
