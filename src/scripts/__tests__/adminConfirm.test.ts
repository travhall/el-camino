/**
 * Tests for adminConfirm (plan 243): a native <dialog> asks before an admin
 * click that emails a customer or changes a Square order, and blocks a double
 * submit. Forms and buttons opt in with `data-confirm`; everything else is left
 * alone, and without JavaScript a form submits as it always did.
 *
 * happy-dom's <dialog> support varies by version, so showModal/close are given
 * a minimal stand-in here. What is under test is this module's behavior, not
 * the platform's focus trapping or Escape handling.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { buildConfirmSpec, init } from '../adminConfirm';

function stubDialog() {
  const proto = HTMLDialogElement.prototype;
  Object.defineProperty(proto, 'showModal', {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.setAttribute('open', '');
    },
  });
  Object.defineProperty(proto, 'close', {
    configurable: true,
    value(this: HTMLDialogElement, returnValue?: string) {
      if (returnValue !== undefined) this.returnValue = returnValue;
      this.removeAttribute('open');
      this.dispatchEvent(new Event('close'));
    },
  });
}

const DIALOG = `
  <dialog id="admin-confirm">
    <p id="admin-confirm-message"></p>
    <p id="admin-confirm-warning" class="hidden"></p>
    <button type="button" id="admin-confirm-cancel">Cancel</button>
    <button type="button" id="admin-confirm-ok">Confirm</button>
  </dialog>`;

const SHIP_FORM = `
  <form id="ship" method="POST" action="/api/admin/mark-shipped"
        data-confirm="Mark Ada's order #AB12CD34 shipped and email the customer a confirmation?"
        data-confirm-action="Mark as shipped"
        data-confirm-warn-if-empty="trackingNumber"
        data-confirm-warning="No tracking number. The email will not include tracking.">
    <input name="orderId" type="hidden" value="ORDER1" />
    <input name="trackingNumber" type="text" />
    <button type="submit" id="ship-btn">Mark as Shipped</button>
  </form>`;

const PLAIN_FORM = `
  <form id="plain" method="POST" action="/api/admin/contact">
    <button type="submit" id="plain-btn">Save</button>
  </form>`;

const REMINDER = `
  <button type="button" id="remind" data-confirm="Email Pat a reminder?"
          data-confirm-action="Send reminder">Send Reminder</button>`;

function submit(form: HTMLFormElement): boolean {
  // Returns true when the event was NOT cancelled (i.e. the submit goes ahead)
  const event = new Event('submit', { bubbles: true, cancelable: true });
  form.dispatchEvent(event);
  return !event.defaultPrevented;
}

const el = <T extends HTMLElement>(id: string) =>
  document.getElementById(id) as T;
const dialogOpen = () => el('admin-confirm').hasAttribute('open');

let teardown: () => void;

beforeEach(() => {
  stubDialog();
  document.body.innerHTML = DIALOG + SHIP_FORM + PLAIN_FORM + REMINDER;
  teardown = init();
});

afterEach(() => {
  teardown();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('buildConfirmSpec', () => {
  it('returns null for an element without data-confirm', () => {
    expect(buildConfirmSpec({}, undefined)).toBeNull();
  });

  it('uses the message and a default action label', () => {
    expect(buildConfirmSpec({ confirm: 'Sure?' }, undefined)).toEqual({
      message: 'Sure?',
      warning: null,
      actionLabel: 'Confirm',
    });
  });

  it('uses data-confirm-action as the button label', () => {
    expect(
      buildConfirmSpec(
        { confirm: 'Sure?', confirmAction: 'Send it' },
        undefined
      )?.actionLabel
    ).toBe('Send it');
  });

  it.each([[''], ['   '], [undefined]])(
    'adds the warning when the watched field is empty (%j)',
    (value) => {
      const spec = buildConfirmSpec(
        {
          confirm: 'Ship it?',
          confirmWarnIfEmpty: 'trackingNumber',
          confirmWarning: 'No tracking number.',
        },
        value
      );
      expect(spec?.warning).toBe('No tracking number.');
    }
  );

  it('adds no warning when the watched field has a value', () => {
    const spec = buildConfirmSpec(
      {
        confirm: 'Ship it?',
        confirmWarnIfEmpty: 'trackingNumber',
        confirmWarning: 'No tracking number.',
      },
      '1Z999'
    );
    expect(spec?.warning).toBeNull();
  });

  it('adds no warning when no field is being watched', () => {
    expect(
      buildConfirmSpec(
        { confirm: 'Ship it?', confirmWarning: 'No tracking number.' },
        ''
      )?.warning
    ).toBeNull();
  });
});

describe('forms without data-confirm', () => {
  it('are left alone: the submit is not cancelled and no dialog opens', () => {
    expect(submit(el<HTMLFormElement>('plain'))).toBe(true);
    expect(dialogOpen()).toBe(false);
    expect(el<HTMLButtonElement>('plain-btn').disabled).toBe(false);
  });
});

describe('a form with data-confirm', () => {
  it('is held back and opens the dialog with the message and action label', () => {
    expect(submit(el<HTMLFormElement>('ship'))).toBe(false);
    expect(dialogOpen()).toBe(true);
    expect(el('admin-confirm-message').textContent).toBe(
      "Mark Ada's order #AB12CD34 shipped and email the customer a confirmation?"
    );
    expect(el('admin-confirm-ok').textContent).toBe('Mark as shipped');
  });

  it('shows the no-tracking warning from the live input value', () => {
    const form = el<HTMLFormElement>('ship');
    submit(form);
    expect(el('admin-confirm-warning').classList.contains('hidden')).toBe(
      false
    );
    expect(el('admin-confirm-warning').textContent).toBe(
      'No tracking number. The email will not include tracking.'
    );

    // Cancel, type a tracking number, ask again: no warning
    el('admin-confirm-cancel').click();
    (form.elements.namedItem('trackingNumber') as HTMLInputElement).value =
      '1Z999';
    submit(form);
    expect(el('admin-confirm-warning').classList.contains('hidden')).toBe(true);
  });

  it('does nothing further when cancelled', () => {
    const form = el<HTMLFormElement>('ship');
    const requestSubmit = vi.spyOn(form, 'requestSubmit');
    submit(form);
    el('admin-confirm-cancel').click();
    expect(dialogOpen()).toBe(false);
    expect(requestSubmit).not.toHaveBeenCalled();
    expect(el<HTMLButtonElement>('ship-btn').disabled).toBe(false);
  });

  it('treats closing the dialog any other way (Escape) as cancel', () => {
    const form = el<HTMLFormElement>('ship');
    const requestSubmit = vi.spyOn(form, 'requestSubmit');
    submit(form);
    el<HTMLDialogElement>('admin-confirm').close(); // what Escape does
    expect(requestSubmit).not.toHaveBeenCalled();
  });

  it('submits exactly once when confirmed, and locks the button against a double click', () => {
    vi.useFakeTimers();
    const form = el<HTMLFormElement>('ship');
    const outcomes: boolean[] = [];
    // Stand in for the browser: requestSubmit fires the submit event again
    vi.spyOn(form, 'requestSubmit').mockImplementation(() => {
      outcomes.push(submit(form));
    });

    submit(form);
    el('admin-confirm-ok').click();
    vi.runAllTimers();

    expect(form.requestSubmit).toHaveBeenCalledTimes(1);
    // The confirmed submit is let through (not cancelled again)...
    expect(outcomes).toEqual([true]);
    // ...and the button is locked so a second click cannot send twice
    expect(el<HTMLButtonElement>('ship-btn').disabled).toBe(true);
    vi.useRealTimers();
  });

  it('asks again for the next submit (the confirmation is single-use)', () => {
    vi.useFakeTimers();
    const form = el<HTMLFormElement>('ship');
    vi.spyOn(form, 'requestSubmit').mockImplementation(() => {
      submit(form);
    });
    submit(form);
    el('admin-confirm-ok').click();
    vi.runAllTimers();
    // A fresh, unconfirmed submit is held back again
    expect(submit(form)).toBe(false);
    vi.useRealTimers();
  });

  it('re-enables the button when the page is restored from the back/forward cache', () => {
    vi.useFakeTimers();
    const form = el<HTMLFormElement>('ship');
    vi.spyOn(form, 'requestSubmit').mockImplementation(() => {
      submit(form);
    });
    submit(form);
    el('admin-confirm-ok').click();
    vi.runAllTimers();
    expect(el<HTMLButtonElement>('ship-btn').disabled).toBe(true);

    const restored = new Event('pageshow') as Event & { persisted: boolean };
    Object.defineProperty(restored, 'persisted', { value: true });
    window.dispatchEvent(restored);
    expect(el<HTMLButtonElement>('ship-btn').disabled).toBe(false);
    vi.useRealTimers();
  });
});

describe('one submit button of a form with data-confirm', () => {
  it('asks for that button only', () => {
    const form = el<HTMLFormElement>('plain');
    form.innerHTML = `
      <button id="save">Save</button>
      <button id="send" data-confirm="Email Pat?">Save and email</button>`;
    const fire = (id: string) => {
      const event = new SubmitEvent('submit', {
        bubbles: true,
        cancelable: true,
        submitter: el(id),
      });
      form.dispatchEvent(event);
      return !event.defaultPrevented;
    };
    expect(fire('save')).toBe(true);
    expect(dialogOpen()).toBe(false);
    expect(fire('send')).toBe(false);
    expect(el('admin-confirm-message').textContent).toBe('Email Pat?');
  });
});

describe('a button with data-confirm (the fetch-based Send Reminder)', () => {
  it('holds the click back from the page’s own handler until confirmed', () => {
    const own = vi.fn();
    el('remind').addEventListener('click', own);

    el('remind').click();
    expect(own).not.toHaveBeenCalled();
    expect(dialogOpen()).toBe(true);
    expect(el('admin-confirm-message').textContent).toBe(
      'Email Pat a reminder?'
    );
    expect(el('admin-confirm-ok').textContent).toBe('Send reminder');

    el('admin-confirm-ok').click();
    expect(own).toHaveBeenCalledTimes(1);
  });

  it('never reaches the page’s handler when cancelled', () => {
    const own = vi.fn();
    el('remind').addEventListener('click', own);
    el('remind').click();
    el('admin-confirm-cancel').click();
    expect(own).not.toHaveBeenCalled();
  });

  it('asks again on the next click', () => {
    const own = vi.fn();
    el('remind').addEventListener('click', own);
    el('remind').click();
    el('admin-confirm-ok').click();
    el('remind').click();
    expect(own).toHaveBeenCalledTimes(1);
    expect(dialogOpen()).toBe(true);
  });
});

describe('without a usable <dialog>', () => {
  it('falls back to window.confirm', () => {
    document.getElementById('admin-confirm')!.remove();
    // happy-dom has no window.confirm; every browser does
    const confirmSpy = vi.fn<(message?: string) => boolean>(() => false);
    vi.stubGlobal('confirm', confirmSpy);
    Object.defineProperty(window, 'confirm', {
      configurable: true,
      value: confirmSpy,
    });
    const form = el<HTMLFormElement>('ship');
    const requestSubmit = vi.spyOn(form, 'requestSubmit');

    expect(submit(form)).toBe(false);
    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(confirmSpy.mock.calls[0]![0]).toContain('shipped and email');
    expect(requestSubmit).not.toHaveBeenCalled();
  });
});

describe('buildConfirmSpec with tracking', () => {
  const data = { confirm: 'Ship?' };

  it('repeats the carrier and number back', () => {
    const spec = buildConfirmSpec(data, undefined, {
      number: ' 9400 ',
      carrier: 'USPS',
    });
    expect(spec?.message).toBe('Ship? Tracking: USPS 9400.');
    expect(spec?.warning).toBeNull();
  });

  it('warns when a number has no carrier', () => {
    const spec = buildConfirmSpec(data, undefined, {
      number: '9400',
      carrier: '',
    });
    expect(spec?.warning).toBe('No carrier chosen for this tracking number.');
  });
});

describe('a form that offers a banner message', () => {
  const setUp = () => {
    el('admin-confirm').insertAdjacentHTML(
      'beforeend',
      `<div id="admin-confirm-notice" hidden>
         <input type="checkbox" id="admin-confirm-announce" />
         <textarea id="admin-confirm-words"></textarea>
       </div>`
    );
    const form = el<HTMLFormElement>('plain');
    form.setAttribute('data-confirm', 'Close for today?');
    form.setAttribute('data-confirm-notice', 'We’re closed today.');
    form.insertAdjacentHTML(
      'beforeend',
      '<input type="hidden" name="announce" /><input type="hidden" name="notice" />'
    );
    form.requestSubmit = vi.fn();
    return form;
  };
  const value = (form: HTMLFormElement, name: string) =>
    (form.elements.namedItem(name) as HTMLInputElement).value;

  it('starts unticked with the words ready, and sends what was chosen', () => {
    const form = setUp();
    submit(form);
    const tick = el<HTMLInputElement>('admin-confirm-announce');
    expect(el('admin-confirm-notice').hidden).toBe(false);
    expect(tick.checked).toBe(false);
    expect(el<HTMLTextAreaElement>('admin-confirm-words').value).toBe(
      'We’re closed today.'
    );

    tick.checked = true;
    el<HTMLTextAreaElement>('admin-confirm-words').value = 'Gone fishing.';
    el('admin-confirm-ok').click();
    expect(value(form, 'announce')).toBe('1');
    expect(value(form, 'notice')).toBe('Gone fishing.');
  });

  it('hides the offer from every other question', () => {
    setUp();
    submit(el<HTMLFormElement>('ship'));
    expect(el('admin-confirm-notice').hidden).toBe(true);
  });
});
