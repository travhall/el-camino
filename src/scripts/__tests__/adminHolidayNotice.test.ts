// @vitest-environment happy-dom
import { describe, it, expect, beforeEach } from 'vitest';
import { init } from '../adminHolidayNotice';

beforeEach(() => {
  document.body.innerHTML = `
    <form data-holiday-form>
      <input name="label" />
      <input type="radio" name="type" value="specific" checked />
      <input type="radio" name="type" value="recurring" />
      <input name="date" />
      <input name="recurringMonth" />
      <input name="recurringDay" />
      <input type="radio" name="hours" value="closed" checked />
      <input type="radio" name="hours" value="short" />
      <input name="open" />
      <input name="close" />
      <textarea name="notice"></textarea>
    </form>`;
  init();
});

const field = (name: string) =>
  document.querySelector<HTMLInputElement>(`[name="${name}"]`)!;
const type = (name: string, value: string) => {
  field(name).value = value;
  field(name).dispatchEvent(new Event('input', { bubbles: true }));
};
const pick = (name: string, value: string) => {
  const radio = document.querySelector<HTMLInputElement>(
    `[name="${name}"][value="${value}"]`
  )!;
  radio.checked = true;
  radio.dispatchEvent(new Event('change', { bubbles: true }));
};
const words = () => field('notice').value;

describe('holiday notice', () => {
  it('writes the words once there is a name and a date', () => {
    type('label', 'New Year');
    expect(words()).toBe('');
    type('date', '2027-01-01');
    expect(words()).toBe('We’re closed Friday, January 1 (New Year).');
  });

  it('follows a yearly date and a short day', () => {
    type('label', 'Christmas Eve');
    pick('type', 'recurring');
    type('recurringMonth', '12');
    type('recurringDay', '24');
    expect(words()).toBe('We’re closed December 24 (Christmas Eve).');
    pick('hours', 'short');
    expect(words()).toBe('');
    type('open', '11:00');
    type('close', '15:00');
    expect(words()).toMatch(/^Short hours December 24 \(Christmas Eve\): /);
  });

  it('leaves the owner’s own words alone', () => {
    type('notice', 'Gone fishing.');
    type('label', 'New Year');
    type('date', '2027-01-01');
    expect(words()).toBe('Gone fishing.');
  });

  it('does nothing on a page without the form', () => {
    document.body.innerHTML = '';
    expect(() => init()).not.toThrow();
  });
});
