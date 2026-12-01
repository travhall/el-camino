import { describe, it, expect } from 'vitest';
import {
  parseRange,
  isOpenBySchedule,
  closesAt,
  nextOpening,
  shopClock,
  type HoursRow,
} from '../openStatus';

// Mon and Tue closed, Wed-Sat 11am-7pm, Sun 11am-5pm (the shop's real week)
const week: HoursRow[] = [
  { day: 'Monday', isOpen: false, hours: 'Closed' },
  { day: 'Tuesday', isOpen: false, hours: 'Closed' },
  { day: 'Wednesday', isOpen: true, hours: '11am - 7pm' },
  { day: 'Thursday', isOpen: true, hours: '11am - 7pm' },
  { day: 'Friday', isOpen: true, hours: '11am - 7pm' },
  { day: 'Saturday', isOpen: true, hours: '11am - 7pm' },
  { day: 'Sunday', isOpen: true, hours: '11am - 5pm' },
];

// Instants are written with the shop's UTC offset (CST, -06:00, in winter) so
// the tests mean the same thing on any machine. 2026-11-30 is a Monday,
// 12-01 a Tuesday, 12-02 a Wednesday, 12-06 a Sunday.
const at = (iso: string) => new Date(iso);

describe('shopClock', () => {
  it('reads the weekday, minutes and date at the shop, not in UTC', () => {
    // 01:00 UTC on Wed Dec 2 is 7pm Tuesday Dec 1 in Eau Claire.
    expect(shopClock(at('2026-12-02T01:00:00Z'))).toEqual({
      weekday: 'Tuesday',
      minutes: 19 * 60,
      date: '2026-12-01',
      monthDay: '12-01',
    });
  });

  it('follows daylight saving: summer is -05:00', () => {
    // 17:30 UTC on Wed Jul 1 is 12:30pm CDT.
    expect(shopClock(at('2026-07-01T17:30:00Z'))).toMatchObject({
      weekday: 'Wednesday',
      minutes: 12 * 60 + 30,
      date: '2026-07-01',
    });
  });

  it('treats midnight as 0 minutes, not 24 hours', () => {
    expect(shopClock(at('2026-12-02T06:00:00Z')).minutes).toBe(0);
  });
});

describe('parseRange', () => {
  it('parses whole hours', () => {
    expect(parseRange('11am - 7pm')).toEqual({
      openMins: 660,
      closeMins: 1140,
      openLabel: '11am',
      closeLabel: '7pm',
    });
  });

  it('parses minutes, which the old badge regex could not', () => {
    const r = parseRange('11:30am - 6:15pm');
    expect(r?.openMins).toBe(11 * 60 + 30);
    expect(r?.closeMins).toBe(18 * 60 + 15);
    expect(r?.openLabel).toBe('11:30am');
    expect(r?.closeLabel).toBe('6:15pm');
  });

  it('handles noon and midnight', () => {
    expect(parseRange('12pm - 12am')).toMatchObject({
      openMins: 720,
      closeMins: 0,
    });
  });

  it('returns null for text that is not a range', () => {
    expect(parseRange('Closed')).toBeNull();
    expect(parseRange('')).toBeNull();
  });
});

describe('isOpenBySchedule', () => {
  it('is open inside the window and closed outside it', () => {
    expect(isOpenBySchedule(week, at('2026-12-02T12:00:00-06:00'))).toBe(true);
    expect(isOpenBySchedule(week, at('2026-12-02T10:59:00-06:00'))).toBe(false);
    expect(isOpenBySchedule(week, at('2026-12-02T19:00:00-06:00'))).toBe(false);
  });

  it('is closed on a closed day', () => {
    expect(isOpenBySchedule(week, at('2026-12-01T12:00:00-06:00'))).toBe(false);
  });

  it('works for a half-hour opening time', () => {
    const rows = week.map((r) =>
      r.day === 'Wednesday' ? { ...r, hours: '11:30am - 7pm' } : r
    );
    expect(isOpenBySchedule(rows, at('2026-12-02T11:15:00-06:00'))).toBe(false);
    expect(isOpenBySchedule(rows, at('2026-12-02T11:45:00-06:00'))).toBe(true);
  });

  it('uses the shop clock, whatever clock the visitor has', () => {
    // 18:00 UTC is noon at the shop. A visitor's wall clock (10am Pacific,
    // 1pm Eastern) does not change the answer: open.
    expect(isOpenBySchedule(week, at('2026-12-02T18:00:00Z'))).toBe(true);
    // 9am Pacific on Wednesday is 11am at the shop: just opened.
    expect(isOpenBySchedule(week, at('2026-12-02T17:00:00Z'))).toBe(true);
    // 8:30am Pacific (10:30am at the shop) is before opening.
    expect(isOpenBySchedule(week, at('2026-12-02T16:30:00Z'))).toBe(false);
  });
});

describe('closesAt', () => {
  it('gives the closing time while open, else null', () => {
    expect(closesAt(week, at('2026-12-02T12:00:00-06:00'))).toBe('7pm');
    expect(closesAt(week, at('2026-12-02T20:00:00-06:00'))).toBeNull();
  });
});

describe('nextOpening', () => {
  it('on a closed Tuesday, tomorrow is Wednesday', () => {
    expect(nextOpening(week, at('2026-12-01T12:00:00-06:00'))).toBe(
      'tomorrow 11am'
    );
  });

  it('skips closed days: on Monday, Tue is closed so it names Wed', () => {
    expect(nextOpening(week, at('2026-11-30T12:00:00-06:00'))).toBe('Wed 11am');
  });

  it('says only the time when it opens later today', () => {
    expect(nextOpening(week, at('2026-12-02T09:00:00-06:00'))).toBe('11am');
  });

  it('looks to the next day after closing', () => {
    expect(nextOpening(week, at('2026-12-02T20:00:00-06:00'))).toBe(
      'tomorrow 11am'
    );
  });

  it('wraps past the weekend into the next week', () => {
    // Sunday after close: Mon and Tue closed, so Wed.
    expect(nextOpening(week, at('2026-12-06T18:00:00-06:00'))).toBe('Wed 11am');
  });

  it('uses the shop weekday late in a UTC day', () => {
    // 03:00 UTC Wed Dec 2 is 9pm Tuesday at the shop: the next opening is
    // tomorrow (Wednesday), not "Thu".
    expect(nextOpening(week, at('2026-12-02T03:00:00Z'))).toBe('tomorrow 11am');
  });

  it('returns null when nothing is open', () => {
    const closed = week.map((r) => ({
      ...r,
      isOpen: false,
      hours: 'Closed',
    }));
    expect(nextOpening(closed, at('2026-12-01T12:00:00-06:00'))).toBeNull();
  });
});
