/** The two short dates on News cards, both read in the shop's timezone. */
import { describe, it, expect } from 'vitest';
import { formatDateNumeric, dayAndMonth } from '../dates';

// 02:00 UTC is still the evening before in Texas
const late = '2026-12-23T02:00:00Z';

describe('formatDateNumeric', () => {
  it('is MM.DD.YY', () => {
    expect(formatDateNumeric('2026-01-05T12:00:00-06:00')).toBe('01.05.26');
  });

  it('keeps the shop day', () => {
    expect(formatDateNumeric(late)).toBe('12.22.26');
  });
});

describe('dayAndMonth', () => {
  it('splits a date for a list row', () => {
    expect(dayAndMonth('2026-01-05T12:00:00-06:00')).toEqual({
      day: '5',
      month: 'Jan 2026',
    });
  });

  it('keeps the shop day', () => {
    expect(dayAndMonth(late).day).toBe('22');
  });
});
