// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  init,
  fillDays,
  refreshLiveStatus,
  CLOSE_BEFORE_OPEN_MESSAGE,
  initClosedConfirm,
} from '../adminStorefront';

const row = (day: string, open: boolean, from = '11:00', to = '19:00') => `
  <details class="hours-row" data-day="${day}">
    <summary><span data-day-summary></span></summary>
    <input type="checkbox" class="hours-toggle" ${open ? 'checked' : ''} />
    <input type="time" class="hours-open" value="${from}" ${open ? '' : 'disabled'} />
    <input type="time" class="hours-close" value="${to}" ${open ? '' : 'disabled'} />
    <button type="button" class="copy-day" ${open ? '' : 'disabled'}>Copy</button>
  </div>`;

const PAGE = `
  <form id="hours-form">
    ${row('Monday', true, '10:00', '17:00')}
    ${row('Tuesday', true)}
    ${row('Wednesday', false, '09:00', '12:00')}
    ${row('Thursday', true, '12:00', '20:00')}
  </form>
  <input type="radio" name="mode" value="auto" checked />
  <input type="radio" name="mode" value="closed" />
  <div id="until-row" class="hidden"></div>
  <form data-holiday-form>
    <input type="radio" name="type" value="specific" checked />
    <input type="radio" name="type" value="recurring" />
    <div id="specific-date-row" data-specific-row></div>
    <div id="recurring-date-row" data-recurring-row class="hidden"></div>
    <select id="holiday-month" name="recurringMonth"><option value="">Month</option><option value="2">Feb</option><option value="4">Apr</option><option value="12">Dec</option></select>
    <select id="holiday-day" name="recurringDay"><option value="">Day</option></select>
  </form>`;

const $ = (sel: string) => document.querySelector(sel) as HTMLElement;
const rows = () => [...document.querySelectorAll<HTMLElement>('.hours-row')];
const get = (day: string, cls: string) =>
  rows()
    .find((r) => r.dataset.day === day)!
    .querySelector(cls) as HTMLInputElement;
const fire = (el: Element, type: string) =>
  el.dispatchEvent(new Event(type, { bubbles: true }));

describe('adminStorefront', () => {
  let teardown: () => void;

  beforeEach(() => {
    document.body.innerHTML = PAGE;
    teardown = init();
  });
  afterEach(() => {
    teardown();
    document.body.innerHTML = '';
  });

  describe('day rows', () => {
    const line = (day: string) =>
      rows()
        .find((r) => r.dataset.day === day)!
        .querySelector('[data-day-summary]')!.textContent;

    it('says what the switch and the times now say', () => {
      const toggle = get('Monday', '.hours-toggle');
      toggle.checked = false;
      fire(toggle, 'change');
      expect(line('Monday')).toBe('Closed');

      toggle.checked = true;
      fire(toggle, 'change');
      get('Monday', '.hours-close').value = '17:30';
      fire(get('Monday', '.hours-close'), 'input');
      expect(line('Monday')).toBe('10am to 5:30pm');
    });

    it('follows times copied from another day', () => {
      get('Monday', '.copy-day').click();
      expect(line('Thursday')).toBe('10am to 5pm');
    });

    it('opens a closed row holding a time the browser will refuse', () => {
      const close = get('Tuesday', '.hours-close');
      close.value = '09:00';
      fire(close, 'input');
      close.checkValidity();
      expect((rows()[1] as HTMLDetailsElement).open).toBe(true);
      expect((rows()[0] as HTMLDetailsElement).open).toBe(false);
    });
  });

  describe('override', () => {
    it('shows the "until" date only when the override is on', () => {
      const closed = document.querySelector<HTMLInputElement>(
        'input[name=mode][value=closed]'
      )!;
      closed.checked = true;
      fire(closed, 'change');
      expect($('#until-row').classList.contains('hidden')).toBe(false);

      const auto = document.querySelector<HTMLInputElement>(
        'input[name=mode][value=auto]'
      )!;
      auto.checked = true;
      fire(auto, 'change');
      expect($('#until-row').classList.contains('hidden')).toBe(true);
    });
  });

  describe('holiday form', () => {
    it('swaps between a one-day date and a yearly month and day', () => {
      const recurring = document.querySelector<HTMLInputElement>(
        'input[name=type][value=recurring]'
      )!;
      recurring.checked = true;
      fire(recurring, 'change');
      expect($('#specific-date-row').classList.contains('hidden')).toBe(true);
      expect($('#recurring-date-row').classList.contains('hidden')).toBe(false);

      const specific = document.querySelector<HTMLInputElement>(
        'input[name=type][value=specific]'
      )!;
      specific.checked = true;
      fire(specific, 'change');
      expect($('#specific-date-row').classList.contains('hidden')).toBe(false);
      expect($('#recurring-date-row').classList.contains('hidden')).toBe(true);
    });

    it('offers only the days the chosen month has', () => {
      const month = $('#holiday-month') as HTMLSelectElement;
      const day = $('#holiday-day') as HTMLSelectElement;
      const counts = () =>
        day.querySelectorAll('option[value]:not([value=""])').length;

      month.value = '4';
      fire(month, 'change');
      expect(counts()).toBe(30);
      month.value = '2';
      fire(month, 'change');
      expect(counts()).toBe(29);
      month.value = '12';
      fire(month, 'change');
      expect(counts()).toBe(31);
    });

    it('keeps the chosen day when the new month has it, and clears it when not', () => {
      const month = $('#holiday-month') as HTMLSelectElement;
      const day = $('#holiday-day') as HTMLSelectElement;
      month.value = '12';
      fire(month, 'change');
      day.value = '30';
      month.value = '4';
      fire(month, 'change');
      expect(day.value).toBe('30');

      day.value = '30';
      month.value = '2';
      fire(month, 'change');
      expect(day.value).toBe('');
    });

    it('fillDays falls back to 31 for no month', () => {
      const select = $('#holiday-day') as HTMLSelectElement;
      fillDays(select, 0);
      expect(
        select.querySelectorAll('option[value]:not([value=""])')
      ).toHaveLength(31);
    });
  });

  describe('weekly hours', () => {
    it('turns a day on and off, taking its times and copy button with it', () => {
      const toggle = get('Wednesday', '.hours-toggle');
      toggle.checked = true;
      fire(toggle, 'change');
      expect(get('Wednesday', '.hours-open').disabled).toBe(false);
      expect(get('Wednesday', '.hours-close').disabled).toBe(false);
      expect(get('Wednesday', '.copy-day').hasAttribute('disabled')).toBe(
        false
      );

      toggle.checked = false;
      fire(toggle, 'change');
      expect(get('Wednesday', '.hours-open').disabled).toBe(true);
      expect(get('Wednesday', '.copy-day').hasAttribute('disabled')).toBe(true);
    });

    it("copies a day's times to the other open days, and leaves closed days alone", () => {
      get('Monday', '.copy-day').click();
      for (const day of ['Tuesday', 'Thursday']) {
        expect(get(day, '.hours-open').value).toBe('10:00');
        expect(get(day, '.hours-close').value).toBe('17:00');
      }
      expect(get('Wednesday', '.hours-open').value).toBe('09:00');
      expect(get('Wednesday', '.hours-close').value).toBe('12:00');
    });

    it('flags a day that closes before it opens, and clears the flag when fixed', () => {
      const close = get('Tuesday', '.hours-close');
      close.value = '08:00';
      fire(close, 'input');
      expect(close.validationMessage).toBe(CLOSE_BEFORE_OPEN_MESSAGE);

      close.value = '18:00';
      fire(close, 'input');
      expect(close.validationMessage).toBe('');
    });

    it('treats closing at the opening time as wrong too', () => {
      const close = get('Tuesday', '.hours-close');
      close.value = '11:00';
      fire(close, 'input');
      expect(close.validationMessage).toBe(CLOSE_BEFORE_OPEN_MESSAGE);
    });

    it('does not flag a closed day, whatever times are left in it', () => {
      const close = get('Wednesday', '.hours-close');
      close.value = '06:00';
      fire(close, 'input');
      expect(close.validationMessage).toBe('');
    });

    it('checks a backwards day that is already on the page when it loads', () => {
      teardown();
      document.body.innerHTML = PAGE.replace('value="17:00"', 'value="09:00"');
      teardown = init();
      expect(get('Monday', '.hours-close').validationMessage).toBe(
        CLOSE_BEFORE_OPEN_MESSAGE
      );
    });
  });

  it('stops listening after teardown', () => {
    teardown();
    const close = get('Tuesday', '.hours-close');
    close.value = '08:00';
    fire(close, 'input');
    expect(close.validationMessage).toBe('');
    teardown = () => {};
  });
});

describe('refreshLiveStatus', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
  });

  it('takes "Customers see" from a fresh copy of the page', async () => {
    document.body.innerHTML =
      '<span id="storefront-live-status" class="old">Closed for Easter</span>';
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          new Response(
            '<span id="storefront-live-status" class="new">Open now</span>'
          )
        )
    );
    await refreshLiveStatus();
    expect($('#storefront-live-status').textContent).toBe('Open now');
    expect($('#storefront-live-status').className).toBe('new');
  });

  it('leaves the line alone when the page cannot be read', async () => {
    document.body.innerHTML =
      '<span id="storefront-live-status">Closed for Easter</span>';
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    await refreshLiveStatus();
    expect($('#storefront-live-status').textContent).toBe('Closed for Easter');
  });
});

describe('initClosedConfirm', () => {
  it('asks only when Closed has no end date', () => {
    document.body.innerHTML = `<form>
      <input type="radio" name="mode" value="auto" />
      <input type="radio" name="mode" value="closed" checked />
      <input type="date" name="until" />
    </form>`;
    const stop = initClosedConfirm(window);
    const form = document.querySelector('form')!;
    const submit = () =>
      form.dispatchEvent(new Event('submit', { cancelable: true }));

    submit();
    expect(form.dataset.confirm).toContain('no end date');

    form.querySelector<HTMLInputElement>('[name="until"]')!.value =
      '2026-12-31';
    submit();
    expect(form.dataset.confirm).toBeUndefined();
    stop();
  });
});
