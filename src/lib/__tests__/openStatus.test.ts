import { describe, it, expect } from 'vitest';
import {
  parseRange,
  isOpenBySchedule,
  closesAt,
  nextOpening,
  shopClock,
  type HoursRow,
  holidayOn,
  scheduleToday,
  closureNotice,
  todaysHours,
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

describe('holidays and short days', () => {
  const week = [
    'Monday',
    'Tuesday',
    'Wednesday',
    'Thursday',
    'Friday',
    'Saturday',
    'Sunday',
  ].map((day) => ({ day, isOpen: true, hours: '11am - 7pm' }));
  const eve = { recurring: '12-24', open: '10:00', close: '14:00' };
  // Thursday, December 24, 2026, 3pm at the shop
  const afterClose = new Date('2026-12-24T21:00:00Z');

  it('prefers a one-time entry over a yearly one', () => {
    const once = { date: '2026-12-24' };

    expect(holidayOn([eve, once], '2026-12-24')).toBe(once);
    expect(holidayOn([eve, once], '2027-12-24')).toBe(eve);
    expect(holidayOn([eve], '2026-12-23')).toBeNull();
  });

  it('gives today the short hours', () => {
    const today = scheduleToday(week, [eve], afterClose);

    expect(today.find((r) => r.day === 'Thursday')?.hours).toBe('10am - 2pm');
    expect(isOpenBySchedule(today, afterClose)).toBe(false);
  });

  it('skips a closed holiday when saying when it opens next', () => {
    const christmas = { recurring: '12-25' };

    expect(nextOpening(week, afterClose, [eve, christmas])).toBe('Sat 11am');
  });
});

describe('closureNotice', () => {
  const holiday = { date: '2027-01-01', notice: 'Closed New Year’s Day.' };
  const auto = { mode: 'auto' as const, holidays: [holiday] };

  it('shows from NOTICE_DAYS before the day through the day, then stops', () => {
    expect(closureNotice(auto, '2026-12-28')).toBeNull();
    expect(closureNotice(auto, '2026-12-29')).toEqual({
      text: holiday.notice,
      last: '2027-01-01',
    });
    expect(closureNotice(auto, '2027-01-01')?.text).toBe(holiday.notice);
    expect(closureNotice(auto, '2027-01-02')).toBeNull();
  });

  it('says nothing for a holiday that has no words', () => {
    const quiet = { mode: 'auto' as const, holidays: [{ date: '2027-01-01' }] };
    expect(closureNotice(quiet, '2027-01-01')).toBeNull();
  });

  it('puts a forced close’s words first, for as long as it lasts', () => {
    const closed = {
      mode: 'closed' as const,
      until: '2027-01-01',
      notice: 'Closed today.',
      holidays: [holiday],
    };
    expect(closureNotice(closed, '2027-01-01')).toEqual({
      text: 'Closed today.',
      last: '2027-01-01',
    });
    expect(closureNotice(closed, '2027-01-02')).toBeNull();
  });

  it('does not announce today’s holiday while forced open', () => {
    const open = { mode: 'open' as const, holidays: [holiday] };
    expect(closureNotice(open, '2027-01-01')).toBeNull();
  });
});

describe('todaysHours', () => {
  const today = '2027-01-01';
  const newYear = { label: 'New Year', recurring: '01-01' };

  it('leaves the week as it is on an ordinary day', () => {
    expect(todaysHours({ mode: 'auto', holidays: [] }, today)).toBeNull();
  });

  it('says Closed on a holiday, and the short hours on a short day', () => {
    expect(todaysHours({ mode: 'auto', holidays: [newYear] }, today)).toBe(
      'Closed'
    );
    const short = { ...newYear, open: '12:00', close: '16:00' };
    expect(todaysHours({ mode: 'auto', holidays: [short] }, today)).toBe(
      '12pm - 4pm'
    );
  });

  it('puts a forced close or open ahead of the holiday', () => {
    const holidays = [newYear];
    expect(todaysHours({ mode: 'closed', holidays: [] }, today)).toBe('Closed');
    expect(todaysHours({ mode: 'open', holidays }, today)).toBe('Open');
  });

  it('ignores an override that has run out', () => {
    const over = { mode: 'closed' as const, until: '2026-12-31', holidays: [] };
    expect(todaysHours(over, today)).toBeNull();
  });
});
