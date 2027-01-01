/**
 * Behaviour for the Hours and status page (plan 248). Every control still works
 * as a plain form without this; the script only makes them kinder:
 *
 *  - the override's "back to the regular schedule after" date shows only when
 *    the override is on
 *  - a holiday is one day or yearly, and a yearly one picks a month, then a day
 *    that month has
 *  - an open day can hand its times to the other open days
 *  - a day that closes at or before it opens says so before saving (the server
 *    checks again, and is the one that counts)
 *
 * Hoisted module, no inline script (see the CSP note in CLAUDE.md).
 */
import { dayHoursLabel, daysInMonth } from '@/lib/admin/storefront';

export const CLOSE_BEFORE_OPEN_MESSAGE =
  'Closing time must be after opening time';

/** Rebuild a day <select> so it offers only the days this month has. */
export function fillDays(select: HTMLSelectElement, month: number): void {
  const max = daysInMonth(month) || 31;
  const chosen = Number(select.value);
  select.replaceChildren();
  const blank = select.ownerDocument.createElement('option');
  blank.value = '';
  blank.textContent = 'Day';
  select.append(blank);
  for (let day = 1; day <= max; day++) {
    const option = select.ownerDocument.createElement('option');
    option.value = String(day);
    option.textContent = String(day);
    select.append(option);
  }
  // Keep the choice if the new month still has that day
  select.value = chosen >= 1 && chosen <= max ? String(chosen) : '';
}

/**
 * After a holiday is removed or put back in place, "Customers see" may be out of
 * date. Only the server knows the answer, so take it from a fresh copy of the
 * page; if that fails, the old line stays until the next load.
 */
export async function refreshLiveStatus(
  doc: Document = document
): Promise<void> {
  const id = 'storefront-live-status';
  const shown = doc.getElementById(id);
  if (!shown) return;
  try {
    const res = await fetch(doc.defaultView!.location.pathname);
    const fresh = new DOMParser()
      .parseFromString(await res.text(), 'text/html')
      .getElementById(id);
    if (!fresh) return;
    shown.textContent = fresh.textContent;
    shown.className = fresh.className;
  } catch (err) {
    console.error('[admin] Could not refresh the shop status:', err);
  }
}

export function init(doc: Document = document): () => void {
  const off: (() => void)[] = [];
  const on = (el: Element | null, type: string, handler: () => void) => {
    if (!el) return;
    el.addEventListener(type, handler);
    off.push(() => el.removeEventListener(type, handler));
  };

  // ── Override: the "until" row only matters when it is on ─────────────────
  const syncOverride = () => {
    const mode = doc.querySelector<HTMLInputElement>(
      'input[name="mode"]:checked'
    )?.value;
    doc
      .getElementById('until-row')
      ?.classList.toggle('hidden', !mode || mode === 'auto');
  };
  doc
    .querySelectorAll<HTMLInputElement>('input[name="mode"]')
    .forEach((radio) => on(radio, 'change', syncOverride));

  // ── Holidays: each form on its own ───────────────────────────────────────
  doc
    .querySelectorAll<HTMLFormElement>('form[data-holiday-form]')
    .forEach((form) => {
      const checked = (name: string) =>
        form.querySelector<HTMLInputElement>(`input[name="${name}"]:checked`)
          ?.value;
      const row = (name: string) => form.querySelector(`[data-${name}-row]`);
      const named = <T extends Element>(name: string) =>
        form.querySelector<T>(`[name="${name}"]`);

      // One day, or every year
      const syncType = () => {
        const yearly = checked('type') === 'recurring';
        row('specific')?.classList.toggle('hidden', yearly);
        row('recurring')?.classList.toggle('hidden', !yearly);
      };
      form
        .querySelectorAll('input[name="type"]')
        .forEach((radio) => on(radio, 'change', syncType));

      const month = named<HTMLSelectElement>('recurringMonth');
      const day = named<HTMLSelectElement>('recurringDay');
      on(month, 'change', () => {
        if (month && day) fillDays(day, Number(month.value));
      });

      // Closed, or a short day with its own times
      const open = named<HTMLInputElement>('open');
      const close = named<HTMLInputElement>('close');
      const syncShortDay = () => {
        const short = checked('hours') === 'short';
        row('short')?.classList.toggle('hidden', !short);
        if (!open || !close) return;
        open.required = close.required = short;
        const backwards =
          short && !!open.value && !!close.value && close.value <= open.value;
        close.setCustomValidity(backwards ? CLOSE_BEFORE_OPEN_MESSAGE : '');
      };
      form
        .querySelectorAll('input[name="hours"]')
        .forEach((radio) => on(radio, 'change', syncShortDay));
      on(open, 'input', syncShortDay);
      on(close, 'input', syncShortDay);
      // A browser puts a choice back on "back" without an event
      syncShortDay();
    });

  // ── Weekly hours ─────────────────────────────────────────────────────────
  const rows = () =>
    [...doc.querySelectorAll<HTMLElement>('.hours-row')].map((row) => ({
      row,
      toggle: row.querySelector<HTMLInputElement>('.hours-toggle'),
      open: row.querySelector<HTMLInputElement>('.hours-open'),
      close: row.querySelector<HTMLInputElement>('.hours-close'),
      copy: row.querySelector<HTMLButtonElement>('.copy-day'),
      summary: row.querySelector<HTMLElement>('[data-day-summary]'),
    }));

  // A day's row is closed until tapped, so its own line has to say what is in it
  const validate = () => {
    for (const { toggle, open, close, summary } of rows()) {
      if (summary) {
        summary.textContent = dayHoursLabel(
          !!toggle?.checked,
          open?.value ?? '',
          close?.value ?? ''
        );
      }
      if (!close) continue;
      const backwards =
        !!toggle?.checked &&
        !!open?.value &&
        !!close.value &&
        close.value <= open.value;
      close.setCustomValidity(backwards ? CLOSE_BEFORE_OPEN_MESSAGE : '');
    }
  };

  for (const { row, toggle, open, close, copy } of rows()) {
    const sync = () => {
      const isOpen = !!toggle?.checked;
      if (open) open.disabled = !isOpen;
      if (close) close.disabled = !isOpen;
      if (copy) copy.disabled = !isOpen;
      validate();
    };
    on(toggle, 'change', sync);
    on(open, 'input', validate);
    on(close, 'input', validate);
    on(copy, 'click', () => {
      for (const other of rows()) {
        if (other.row === row || !other.toggle?.checked) continue;
        if (other.open && open) other.open.value = open.value;
        if (other.close && close) other.close.value = close.value;
      }
      validate();
    });
  }
  validate();

  // The browser cannot point at a control inside a closed row, and would refuse
  // the save without saying why. `invalid` does not bubble, hence the capture.
  const reveal = (event: Event) => {
    (event.target as Element).closest('details')?.setAttribute('open', '');
  };
  doc.addEventListener('invalid', reveal, true);
  off.push(() => doc.removeEventListener('invalid', reveal, true));

  return () => off.forEach((fn) => fn());
}

/**
 * "Closed" with no end date shuts the shop until someone changes it back, so
 * that one save asks first. Runs on `window` in the capture phase, ahead of the
 * confirm dialog's own listener on `document`.
 */
export function initClosedConfirm(win: Window = window): () => void {
  const onSubmit = (event: Event) => {
    const form = event.target as HTMLFormElement;
    const mode = form.elements?.namedItem('mode') as RadioNodeList | null;
    const until = form.elements?.namedItem('until') as HTMLInputElement | null;
    if (!mode || !until) return;
    if (mode.value === 'closed' && !until.value) {
      form.dataset.confirm =
        'Close the shop with no end date? The website will say Closed until you change it back.';
      form.dataset.confirmAction = 'Close until I change it';
    } else {
      delete form.dataset.confirm;
      delete form.dataset.confirmAction;
    }
  };
  win.addEventListener('submit', onSubmit, true);
  return () => win.removeEventListener('submit', onSubmit, true);
}
