// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { init } from '../adminKeepEdits';

const PAGE = `
  <p id="unsaved-notice" hidden></p>
  <form id="hours" data-keep="Weekly hours">
    <input type="checkbox" name="isOpen_Monday" />
    <input type="time" name="open_Monday" value="11:00" />
  </form>
  <form id="override" data-keep="Override">
    <input type="hidden" name="action" value="save-override" />
    <input type="radio" name="mode" value="auto" checked />
    <input type="radio" name="mode" value="closed" />
  </form>
  <form id="holiday" data-keep="New holiday">
    <details><summary>Add a holiday</summary><input type="text" name="label" value="" /></details>
    <select name="recurringMonth"><option value="">Month</option><option value="12">December</option></select>
    <button type="submit">Add</button>
  </form>`;

const form = (id: string) => document.getElementById(id) as HTMLFormElement;
const control = <T extends Element = HTMLInputElement>(sel: string) =>
  document.querySelector(sel) as unknown as T;
const submit = (id: string) => {
  const event = new Event('submit', { bubbles: true, cancelable: true });
  form(id).dispatchEvent(event);
  return event;
};
const notice = () => document.getElementById('unsaved-notice')!;

describe('adminKeepEdits', () => {
  let teardown = () => {};

  /** The page as the server renders it again after a save. */
  const load = () => {
    teardown();
    document.body.innerHTML = PAGE;
    teardown = init();
  };

  beforeEach(() => {
    sessionStorage.clear();
    load();
  });
  afterEach(() => {
    teardown();
    teardown = () => {};
    document.body.innerHTML = '';
  });

  it('opens the closed row that holds what it brought back', () => {
    control('[name="label"]').value = 'Easter';
    submit('hours');
    load();
    expect(control<HTMLDetailsElement>('#holiday details').open).toBe(true);
  });

  it('keeps what was typed in other forms when one form is saved', () => {
    control('[name="open_Monday"]').value = '09:00';
    control('[name="isOpen_Monday"]').checked = true;
    control('[value="closed"]').checked = true;
    submit('holiday');
    load();
    expect(control('[name="open_Monday"]').value).toBe('09:00');
    expect(control('[name="isOpen_Monday"]').checked).toBe(true);
    expect(control('[value="closed"]').checked).toBe(true);
  });

  it('says which forms are still not saved', () => {
    control('[name="open_Monday"]').value = '09:00';
    submit('holiday');
    load();
    expect(notice().hidden).toBe(false);
    expect(notice().textContent).toBe(
      'Not saved yet: Weekly hours. What you typed is still there. Press its Save button to keep it.'
    );
  });

  it('does not bring back the form that was saved', () => {
    control('[name="label"]').value = 'Easter';
    submit('holiday');
    load();
    expect(control('[name="label"]').value).toBe('');
    expect(notice().hidden).toBe(true);
  });

  it('leaves untouched controls to the server, and says nothing', () => {
    submit('holiday');
    load();
    expect(sessionStorage.length).toBe(0);
    expect(notice().hidden).toBe(true);
  });

  it('restores once only', () => {
    control('[name="open_Monday"]').value = '09:00';
    submit('holiday');
    load();
    load();
    expect(control('[name="open_Monday"]').value).toBe('11:00');
  });

  it('tells the page scripts that the values changed', () => {
    control('[value="closed"]').checked = true;
    submit('holiday');
    teardown();
    document.body.innerHTML = PAGE;
    const seen: string[] = [];
    form('override').addEventListener('change', (e) =>
      seen.push((e.target as HTMLInputElement).value)
    );
    teardown = init();
    expect(seen).toEqual(['closed']);
  });

  it('keeps a select choice, and ignores a select left alone', () => {
    submit('hours');
    expect(sessionStorage.length).toBe(0);
    control<HTMLSelectElement>('[name="recurringMonth"]').value = '12';
    submit('hours');
    load();
    expect(control<HTMLSelectElement>('[name="recurringMonth"]').value).toBe(
      '12'
    );
  });

  it('keeps nothing when a script handles the submit in place', () => {
    control('[name="open_Monday"]').value = '09:00';
    form('holiday').addEventListener('submit', (e) => e.preventDefault());
    submit('holiday');
    expect(sessionStorage.length).toBe(0);
  });
});
