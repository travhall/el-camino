import { describe, it, expect } from 'vitest';
import {
  MONTHS,
  daysInMonth,
  toMonthDay,
  parseMonthDay,
  monthDayLabel,
  nextOccurrence,
  groupHolidays,
  closeBeforeOpen,
  bannerStatus,
  bannerError,
  EMPTY_BANNER_MESSAGE,
  dayHoursLabel,
} from '../storefront';

describe('dayHoursLabel', () => {
  it('says the open hours in words a person would', () => {
    expect(dayHoursLabel(true, '11:00', '19:00')).toBe('11am to 7pm');
    expect(dayHoursLabel(true, '12:30', '00:00')).toBe('12:30pm to 12am');
  });

  it('says Closed for a day switched off or without both times', () => {
    expect(dayHoursLabel(false, '11:00', '19:00')).toBe('Closed');
    expect(dayHoursLabel(true, '', '19:00')).toBe('Closed');
  });
});

describe('month and day', () => {
  it('knows how many days each month allows', () => {
    expect(MONTHS).toHaveLength(12);
    expect(daysInMonth(1)).toBe(31);
    expect(daysInMonth(4)).toBe(30);
    expect(daysInMonth(2)).toBe(29); // a yearly Feb 29 is allowed
    expect(daysInMonth(12)).toBe(31);
    expect(daysInMonth(0)).toBe(0);
    expect(daysInMonth(13)).toBe(0);
  });

  it('builds the two-digit form the server stores, or null', () => {
    expect(toMonthDay(12, 25)).toBe('12-25');
    expect(toMonthDay(7, 4)).toBe('07-04');
    expect(toMonthDay(2, 29)).toBe('02-29');
    expect(toMonthDay(2, 30)).toBeNull();
    expect(toMonthDay(4, 31)).toBeNull();
    expect(toMonthDay(13, 1)).toBeNull();
    expect(toMonthDay(0, 1)).toBeNull();
    expect(toMonthDay(1, 0)).toBeNull();
    expect(toMonthDay(1.5, 1)).toBeNull();
    expect(toMonthDay(NaN, 1)).toBeNull();
  });

  it('parses it back, and rejects anything else', () => {
    expect(parseMonthDay('12-25')).toEqual({ month: 12, day: 25 });
    expect(parseMonthDay('02-30')).toBeNull();
    expect(parseMonthDay('2-5')).toBeNull();
    expect(parseMonthDay('2026-12-25')).toBeNull();
    expect(parseMonthDay('')).toBeNull();
  });

  it('labels a month-day or a full date in words', () => {
    expect(monthDayLabel('12-25')).toBe('December 25');
    expect(monthDayLabel('2026-12-02')).toBe('December 2');
    expect(monthDayLabel('nonsense')).toBe('nonsense');
  });
});

describe('nextOccurrence', () => {
  const today = '2026-11-29';

  it('keeps a one-time holiday that is today or later, and drops a past one', () => {
    expect(nextOccurrence({ date: '2026-11-29' }, today)).toBe('2026-11-29');
    expect(nextOccurrence({ date: '2027-01-01' }, today)).toBe('2027-01-01');
    expect(nextOccurrence({ date: '2026-11-28' }, today)).toBeNull();
  });

  it('finds the next time a yearly holiday falls, this year or next', () => {
    expect(nextOccurrence({ recurring: '12-25' }, today)).toBe('2026-12-25');
    expect(nextOccurrence({ recurring: '11-29' }, today)).toBe('2026-11-29');
    expect(nextOccurrence({ recurring: '07-04' }, today)).toBe('2027-07-04');
  });

  it('is null for an entry with no usable date', () => {
    expect(nextOccurrence({}, today)).toBeNull();
    expect(nextOccurrence({ recurring: 'bad' }, today)).toBeNull();
  });
});

describe('groupHolidays', () => {
  const today = '2026-11-29';
  const holidays = [
    { id: 'a', label: 'Christmas', recurring: '12-25' },
    { id: 'b', label: 'Old retreat', date: '2026-03-01' },
    { id: 'c', label: 'Thanksgiving', date: '2026-11-26' },
    { id: 'd', label: 'July 4th', recurring: '07-04' },
    { id: 'e', label: 'Inventory', date: '2026-12-02' },
    { id: 'f', label: 'Older retreat', date: '2025-03-01' },
  ];

  it('orders upcoming by when they next happen, across the year end', () => {
    const { upcoming } = groupHolidays(holidays, today);
    expect(upcoming.map((h) => h.label)).toEqual([
      'Inventory',
      'Christmas',
      'July 4th',
    ]);
    expect(upcoming.map((h) => h.next)).toEqual([
      '2026-12-02',
      '2026-12-25',
      '2027-07-04',
    ]);
  });

  it('sets past one-time holidays aside, most recent first', () => {
    const { past } = groupHolidays(holidays, today);
    expect(past.map((h) => h.label)).toEqual([
      'Thanksgiving',
      'Old retreat',
      'Older retreat',
    ]);
  });

  it('never drops a yearly holiday into the past', () => {
    const { upcoming, past } = groupHolidays(
      [{ id: 'x', label: 'New Year', recurring: '01-01' }],
      '2026-12-31'
    );
    expect(past).toEqual([]);
    expect(upcoming[0].next).toBe('2027-01-01');
  });

  it('does not mutate what it is given', () => {
    const input = [...holidays];
    groupHolidays(input, today);
    expect(input).toEqual(holidays);
  });

  it('copes with none', () => {
    expect(groupHolidays([], today)).toEqual({ upcoming: [], past: [] });
  });
});

describe('closeBeforeOpen', () => {
  const day = (d: string, open: string, close: string, isOpen = true) => ({
    day: d,
    isOpen,
    open,
    close,
  });

  it('lists open days that close at or before they open', () => {
    expect(
      closeBeforeOpen([
        day('Monday', '11:00', '19:00'),
        day('Tuesday', '19:00', '11:00'),
        day('Wednesday', '11:00', '11:00'),
      ])
    ).toEqual(['Tuesday', 'Wednesday']);
  });

  it('ignores closed days and days with no times', () => {
    expect(
      closeBeforeOpen([
        day('Sunday', '', '', false),
        day('Monday', '19:00', '11:00', false),
        day('Tuesday', '', '10:00'),
      ])
    ).toEqual([]);
  });
});

describe('bannerStatus', () => {
  const today = '2026-11-29';
  const banner = (over = {}) => ({
    text: 'Sale Saturday',
    active: true,
    expiresAt: null as string | null,
    ...over,
  });

  it('is live, and says when it stops if it has an end', () => {
    expect(bannerStatus(banner(), today)).toEqual({
      state: 'live',
      label: 'Live now',
    });
    expect(bannerStatus(banner({ expiresAt: '2026-12-02' }), today)).toEqual({
      state: 'live',
      label: 'Live now, stops showing on December 2',
    });
  });

  it('is off when switched off, whatever else is true', () => {
    expect(bannerStatus(banner({ active: false }), today)).toEqual({
      state: 'off',
      label: 'Not showing: switched off',
    });
    expect(
      bannerStatus(banner({ active: false, expiresAt: '2026-01-01' }), today)
        .state
    ).toBe('off');
  });

  it('is off, and says why, when there is no message', () => {
    expect(bannerStatus(banner({ text: '   ' }), today)).toEqual({
      state: 'off',
      label: 'Not showing: there is no message',
    });
  });

  it('is expired on its expiry date, not the day after', () => {
    expect(bannerStatus(banner({ expiresAt: '2026-11-29' }), today)).toEqual({
      state: 'expired',
      label: 'Not showing: expired on November 29',
    });
    expect(bannerStatus(banner({ expiresAt: '2026-11-30' }), today).state).toBe(
      'live'
    );
  });
});

describe('bannerError', () => {
  it('refuses a banner that is on with nothing to say', () => {
    expect(bannerError({ active: true, text: '' })).toBe(EMPTY_BANNER_MESSAGE);
    expect(bannerError({ active: true, text: '  \n ' })).toBe(
      EMPTY_BANNER_MESSAGE
    );
  });

  it('allows an empty banner that is off, and a message that is on', () => {
    expect(bannerError({ active: false, text: '' })).toBeNull();
    expect(bannerError({ active: true, text: 'Sale!' })).toBeNull();
  });
});
