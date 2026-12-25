import { describe, it, expect, beforeEach } from 'vitest';
import { markToday } from '../markToday';

const marked = () =>
  Array.from(document.querySelectorAll('[aria-current="date"]')).map((el) =>
    el.getAttribute('data-day')
  );

beforeEach(() => {
  document.body.innerHTML = ['Monday', 'Thursday', 'Friday', 'Saturday']
    .map((day) => `<li data-day="${day}">${day}</li>`)
    .join('');
});

describe('markToday', () => {
  it('marks only the row for the day given', () => {
    markToday(document, new Date(2026, 11, 25, 12)); // a Friday

    expect(marked()).toEqual(['Friday']);
  });

  it('moves the mark when run again on another day', () => {
    markToday(document, new Date(2026, 11, 25, 12));
    markToday(document, new Date(2026, 11, 26, 12));

    expect(marked()).toEqual(['Saturday']);
  });
});
