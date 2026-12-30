import { describe, expect, it } from 'vitest';
import {
  formatEventDate,
  formatEventTime,
  hasPassed,
  isDate,
  isTime,
  readTimes,
} from '../eventDate';

describe('formatEventDate', () => {
  it.each([
    ['2027-01-09', 'Saturday, January 9, 2027'],
    ['2027-01-01', 'Friday, January 1, 2027'],
    ['2026-12-31', 'Thursday, December 31, 2026'],
    // The day the clocks change in Chicago.
    ['2027-03-14', 'Sunday, March 14, 2027'],
  ])('writes %s as %s, whatever the zone', (date, words) => {
    expect(formatEventDate(date)).toBe(words);
  });
});

describe('formatEventTime', () => {
  it.each([
    ['14:00', '18:00', '2:00 PM – 6:00 PM'],
    ['14:00', '', '2:00 PM'],
    ['', '', ''],
    ['00:00', '12:00', '12:00 AM – 12:00 PM'],
    ['09:05', '', '9:05 AM'],
    ['23:59', '', '11:59 PM'],
  ])('writes %s to %s as "%s"', (start, end, words) => {
    expect(formatEventTime(start, end)).toBe(words);
  });
});

describe('hasPassed', () => {
  // Chicago is UTC-6 in January.
  it.each([
    ['the morning before', '2027-01-08T15:00:00Z', false],
    ["the event's own morning", '2027-01-09T15:00:00Z', false],
    [
      "the event's own evening, the next day in UTC",
      '2027-01-10T02:00:00Z',
      false,
    ],
    ['the last minute of the day', '2027-01-10T05:59:00Z', false],
    ['just after midnight', '2027-01-10T06:00:00Z', true],
    ['a year later', '2028-01-01T00:00:00Z', true],
  ])('%s', (_, now, passed) => {
    expect(hasPassed('2027-01-09', new Date(now))).toBe(passed);
  });

  it('follows summer time', () => {
    // UTC-5 in July.
    expect(hasPassed('2027-07-10', new Date('2027-07-11T04:59:00Z'))).toBe(
      false
    );
    expect(hasPassed('2027-07-10', new Date('2027-07-11T05:00:00Z'))).toBe(
      true
    );
  });

  it('is measured from now when not told otherwise', () => {
    expect(hasPassed('2000-01-01')).toBe(true);
    expect(hasPassed('2999-01-01')).toBe(false);
  });
});

describe('isDate and isTime', () => {
  it.each(['2027-01-09', '2028-02-29', '2026-12-31'])('takes %s', (date) => {
    expect(isDate(date)).toBe(true);
  });

  it.each([
    '2027-02-30',
    '2027-02-29',
    '2027-13-01',
    '2027-00-10',
    '2027-01-00',
    '2027-1-9',
    '01/09/2027',
    '2027-01-09T10:00',
    '',
  ])('refuses the date "%s"', (date) => {
    expect(isDate(date)).toBe(false);
  });

  it.each(['00:00', '09:30', '23:59'])('takes %s', (time) => {
    expect(isTime(time)).toBe(true);
  });

  it.each(['25:00', '24:00', '12:60', '9:30', '12:00:00', '2pm', ''])(
    'refuses the time "%s"',
    (time) => {
      expect(isTime(time)).toBe(false);
    }
  );
});

describe('readTimes', () => {
  it('says the times and how long, with nothing to check', () => {
    expect(readTimes('11:00', '15:30')).toEqual({
      text: '11:00 AM to 3:30 PM · 4 hrs 30 min',
      odd: false,
      fix: null,
    });
    expect(readTimes('18:00', '00:00').odd).toBe(false);
    expect(readTimes('14:00', '').text).toBe('Starts 2:00 PM');
    expect(readTimes('', '15:00').text).toBe('');
  });

  it('catches an afternoon end left on AM', () => {
    expect(readTimes('11:00', '03:00')).toEqual({
      text: '11:00 AM to 3:00 AM next day · 16 hrs',
      odd: true,
      fix: { field: 'end', time: '15:00', label: 'Use 3:00 PM' },
    });
  });

  it('catches an afternoon start left on AM', () => {
    expect(readTimes('02:00', '16:00').fix?.label).toBe('Use 2:00 PM');
    expect(readTimes('02:00', '').fix).toMatchObject({ field: 'start' });
  });

  it('warns when the end is the start, and offers the other half', () => {
    expect(readTimes('11:00', '11:00').odd).toBe(true);
    expect(readTimes('11:00', '11:00').fix).toBeNull();
  });
});
