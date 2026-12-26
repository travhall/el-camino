import { describe, it, expect, beforeEach } from 'vitest';
import { markToday } from '../markToday';

const marked = () =>
  Array.from(document.querySelectorAll('[aria-current="date"]')).map((el) =>
    el.getAttribute('data-days')
  );

beforeEach(() => {
  document.body.innerHTML = [
    'Monday Tuesday',
    'Wednesday Thursday Friday',
    'Saturday',
  ]
    .map((days) => `<li data-days="${days}">${days}</li>`)
    .join('');
});

describe('markToday', () => {
  it('marks only the row that holds the day', () => {
    markToday(document, new Date('2026-12-25T18:00:00Z')); // a Friday

    expect(marked()).toEqual(['Wednesday Thursday Friday']);
  });

  it('moves the mark when run again on another day', () => {
    markToday(document, new Date('2026-12-25T18:00:00Z'));
    markToday(document, new Date('2026-12-26T18:00:00Z'));

    expect(marked()).toEqual(['Saturday']);
  });

  // 9pm Friday in Eau Claire is already Saturday in UTC and further east
  it('goes by the day at the shop, not where the visitor is', () => {
    markToday(document, new Date('2026-12-26T03:00:00Z'));

    expect(marked()).toEqual(['Wednesday Thursday Friday']);
  });
});
