import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/admin/auth', () => ({
  isAdminAuthenticated: vi.fn().mockReturnValue(true),
  parseAdminFormData: vi.fn(async (request: Request) => {
    try {
      return await request.formData();
    } catch {
      return null;
    }
  }),
}));

vi.mock('@/lib/shopStatus', () => ({
  getShopStatusConfig: vi.fn(),
  saveShopStatusConfig: vi.fn(),
}));

import { POST } from '../shop-status';
import { isAdminAuthenticated } from '@/lib/admin/auth';
import { getShopStatusConfig, saveShopStatusConfig } from '@/lib/shopStatus';

const URL_BASE = 'https://example.com/api/admin/shop-status';

type Context = Parameters<typeof POST>[0];

function makeContext(fields: Record<string, string>): Context {
  const formData = new FormData();
  for (const [key, value] of Object.entries(fields)) formData.set(key, value);
  const request = new Request(URL_BASE, { method: 'POST', body: formData });
  return {
    request,
    cookies: {},
    redirect: (url: string) =>
      new Response(null, { status: 302, headers: { Location: url } }),
  } as unknown as Context;
}

const baseConfig = () => ({
  mode: 'auto' as const,
  until: undefined,
  holidays: [],
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(isAdminAuthenticated).mockReturnValue(true);
  vi.mocked(getShopStatusConfig).mockResolvedValue(baseConfig());
});

describe('POST /api/admin/shop-status', () => {
  it('returns to Today after a save when the post came from Today', async () => {
    const res = await POST(
      makeContext({
        action: 'save-override',
        mode: 'closed',
        until: '2026-11-23',
        from: '/admin',
      })
    );
    expect(res.headers.get('Location')).toBe('/admin?saved=override');
    expect(saveShopStatusConfig).toHaveBeenCalledWith(
      expect.objectContaining({ mode: 'closed', until: '2026-11-23' })
    );
  });

  it('only ever returns to /admin or the status page, whatever "from" says', async () => {
    for (const from of [
      '/admin/orders',
      'https://evil.test/',
      '//evil.test',
      '',
    ]) {
      const res = await POST(
        makeContext({ action: 'save-override', mode: 'auto', from })
      );
      expect(res.headers.get('Location')).toBe(
        '/admin/storefront/hours?saved=override'
      );
    }
  });

  it('redirects to login when not authenticated', async () => {
    vi.mocked(isAdminAuthenticated).mockReturnValue(false);
    const res = await POST(
      makeContext({ action: 'save-override', mode: 'closed' })
    );
    expect(res.status).toBe(302);
    expect(res.headers.get('Location')).toContain('/admin/login');
  });

  it('returns 400 for an unknown action', async () => {
    const res = await POST(makeContext({ action: 'bogus' }));
    expect(res.status).toBe(400);
  });

  describe('save-override', () => {
    it('rejects an invalid mode', async () => {
      const res = await POST(
        makeContext({ action: 'save-override', mode: 'sometimes' })
      );
      expect(res.status).toBe(400);
      expect(saveShopStatusConfig).not.toHaveBeenCalled();
    });

    it('saves mode and until, then redirects', async () => {
      const res = await POST(
        makeContext({
          action: 'save-override',
          mode: 'closed',
          until: '2026-08-01',
        })
      );
      expect(saveShopStatusConfig).toHaveBeenCalledWith(
        expect.objectContaining({ mode: 'closed', until: '2026-08-01' })
      );
      expect(res.status).toBe(302);
      expect(res.headers.get('Location')).toContain('saved=override');
    });

    it('defaults until to undefined when the until field is not provided', async () => {
      const res = await POST(
        makeContext({ action: 'save-override', mode: 'closed' })
      );
      expect(saveShopStatusConfig).toHaveBeenCalledWith(
        expect.objectContaining({ mode: 'closed', until: undefined })
      );
      expect(res.status).toBe(302);
    });

    it('clears until when reverting to auto', async () => {
      vi.mocked(getShopStatusConfig).mockResolvedValue({
        mode: 'closed',
        until: '2026-08-01',
        holidays: [],
      });
      await POST(
        makeContext({
          action: 'save-override',
          mode: 'auto',
          until: '2026-09-01',
        })
      );
      expect(saveShopStatusConfig).toHaveBeenCalledWith(
        expect.objectContaining({ mode: 'auto', until: undefined })
      );
    });
  });

  describe('add-holiday', () => {
    it('redirects with missing-label error when label is empty', async () => {
      const res = await POST(
        makeContext({
          action: 'add-holiday',
          label: '',
          type: 'date',
          date: '2026-12-25',
        })
      );
      expect(res.status).toBe(302);
      expect(res.headers.get('Location')).toContain('error=missing-label');
    });

    it('redirects with invalid-date error for a malformed one-time date', async () => {
      const res = await POST(
        makeContext({
          action: 'add-holiday',
          label: 'Xmas',
          type: 'date',
          date: '12/25/2026',
        })
      );
      expect(res.status).toBe(302);
      expect(res.headers.get('Location')).toContain('error=invalid-date');
    });

    it('redirects with invalid-date error for a malformed recurring date', async () => {
      const res = await POST(
        makeContext({
          action: 'add-holiday',
          label: 'Xmas',
          type: 'recurring',
          recurring: 'December 25',
        })
      );
      expect(res.status).toBe(302);
      expect(res.headers.get('Location')).toContain('error=invalid-date');
    });

    it('adds a yearly holiday from the month and day pickers', async () => {
      const res = await POST(
        makeContext({
          action: 'add-holiday',
          label: 'Christmas',
          type: 'recurring',
          recurringMonth: '12',
          recurringDay: '25',
        })
      );
      expect(saveShopStatusConfig).toHaveBeenCalledWith(
        expect.objectContaining({
          holidays: [
            expect.objectContaining({
              label: 'Christmas',
              recurring: '12-25',
            }),
          ],
        })
      );
      expect(res.headers.get('Location')).toContain('saved=holiday');
    });

    it('pads a single-digit month and day', async () => {
      await POST(
        makeContext({
          action: 'add-holiday',
          label: 'July 4th',
          type: 'recurring',
          recurringMonth: '7',
          recurringDay: '4',
        })
      );
      expect(saveShopStatusConfig).toHaveBeenCalledWith(
        expect.objectContaining({
          holidays: [expect.objectContaining({ recurring: '07-04' })],
        })
      );
    });

    it('still accepts "MM-DD" typed as before', async () => {
      await POST(
        makeContext({
          action: 'add-holiday',
          label: 'Xmas',
          type: 'recurring',
          recurring: '12-25',
        })
      );
      expect(saveShopStatusConfig).toHaveBeenCalledWith(
        expect.objectContaining({
          holidays: [expect.objectContaining({ recurring: '12-25' })],
        })
      );
    });

    it('rejects a day the month does not have, and a missing day or month', async () => {
      const cases: Record<string, string>[] = [
        { recurringMonth: '2', recurringDay: '30' },
        { recurringMonth: '4', recurringDay: '31' },
        { recurringMonth: '13', recurringDay: '1' },
        { recurringMonth: '12', recurringDay: '' },
        { recurringMonth: '', recurringDay: '25' },
        { recurring: '13-45' },
      ];
      for (const fields of cases) {
        vi.mocked(saveShopStatusConfig).mockClear();
        const res = await POST(
          makeContext({
            action: 'add-holiday',
            label: 'Xmas',
            type: 'recurring',
            ...fields,
          })
        );
        expect(res.headers.get('Location'), JSON.stringify(fields)).toContain(
          'error=invalid-date'
        );
        expect(saveShopStatusConfig).not.toHaveBeenCalled();
      }
    });

    it('adds a valid one-time holiday and redirects', async () => {
      const res = await POST(
        makeContext({
          action: 'add-holiday',
          label: 'Xmas',
          type: 'date',
          date: '2026-12-25',
        })
      );
      expect(saveShopStatusConfig).toHaveBeenCalledWith(
        expect.objectContaining({
          holidays: [
            expect.objectContaining({ label: 'Xmas', date: '2026-12-25' }),
          ],
        })
      );
      expect(res.status).toBe(302);
      expect(res.headers.get('Location')).toContain('saved=holiday');
    });

    it('adds a valid recurring holiday', async () => {
      await POST(
        makeContext({
          action: 'add-holiday',
          label: 'Xmas',
          type: 'recurring',
          recurring: '12-25',
        })
      );
      expect(saveShopStatusConfig).toHaveBeenCalledWith(
        expect.objectContaining({
          holidays: [
            expect.objectContaining({ label: 'Xmas', recurring: '12-25' }),
          ],
        })
      );
    });
  });

  describe('remove-holiday', () => {
    it('returns 400 when id is missing', async () => {
      const res = await POST(makeContext({ action: 'remove-holiday' }));
      expect(res.status).toBe(400);
    });

    it('removes the matching holiday and redirects', async () => {
      vi.mocked(getShopStatusConfig).mockResolvedValue({
        mode: 'auto',
        until: undefined,
        holidays: [
          { id: 'keep', label: 'New Year', date: '2027-01-01' },
          { id: 'remove-me', label: 'Xmas', date: '2026-12-25' },
        ],
      });

      const res = await POST(
        makeContext({ action: 'remove-holiday', id: 'remove-me' })
      );
      expect(saveShopStatusConfig).toHaveBeenCalledWith(
        expect.objectContaining({
          holidays: [{ id: 'keep', label: 'New Year', date: '2027-01-01' }],
        })
      );
      expect(res.status).toBe(302);
      expect(res.headers.get('Location')).toContain('removed=holiday');
    });
  });
});

const asFetch = (context: Context): Context => {
  context.request.headers.set('accept', 'application/json');
  return context;
};

describe('removing a holiday, with Undo', () => {
  const xmas = { id: 'h1', label: 'Christmas', recurring: '12-25' };
  const retreat = { id: 'h2', label: 'Retreat', date: '2027-03-01' };
  const withHolidays = (holidays: (typeof xmas | typeof retreat)[]) =>
    vi
      .mocked(getShopStatusConfig)
      .mockResolvedValue({ ...baseConfig(), holidays });

  it('gives a script the removed holiday, so it can put it back', async () => {
    withHolidays([xmas, retreat]);
    const res = await POST(
      asFetch(makeContext({ action: 'remove-holiday', id: 'h1' }))
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, removed: xmas });
    expect(saveShopStatusConfig).toHaveBeenCalledWith(
      expect.objectContaining({ holidays: [retreat] })
    );
  });

  it('tells a script when the holiday was already gone', async () => {
    withHolidays([retreat]);
    const res = await POST(
      asFetch(makeContext({ action: 'remove-holiday', id: 'h1' }))
    );
    expect(res.status).toBe(404);
    expect(saveShopStatusConfig).not.toHaveBeenCalled();
  });

  it('puts a removed holiday back as it was', async () => {
    withHolidays([retreat]);
    const res = await POST(
      asFetch(makeContext({ action: 'restore-holiday', ...xmas }))
    );
    expect(res.status).toBe(200);
    expect(saveShopStatusConfig).toHaveBeenCalledWith(
      expect.objectContaining({ holidays: [retreat, xmas] })
    );
  });

  it('does not double a holiday that is still there', async () => {
    withHolidays([xmas]);
    await POST(asFetch(makeContext({ action: 'restore-holiday', ...xmas })));
    expect(saveShopStatusConfig).toHaveBeenCalledWith(
      expect.objectContaining({ holidays: [xmas] })
    );
  });

  it('refuses to restore something that is not a holiday', async () => {
    withHolidays([]);
    const notHolidays: Record<string, string>[] = [
      { id: 'h1', label: '', date: '2027-03-01' },
      { id: '', label: 'No id', date: '2027-03-01' },
      { id: 'h1', label: 'Bad date', date: 'soon' },
      { id: 'h1', label: 'Bad day', recurring: '02-30' },
      { id: 'h1', label: 'No date' },
    ];
    for (const fields of notHolidays) {
      const res = await POST(
        asFetch(makeContext({ action: 'restore-holiday', ...fields }))
      );
      expect(res.status, JSON.stringify(fields)).toBe(400);
    }
    expect(saveShopStatusConfig).not.toHaveBeenCalled();
  });

  it('answers a signed-out script with a 401, not the login page', async () => {
    vi.mocked(isAdminAuthenticated).mockReturnValue(false);
    const res = await POST(
      asFetch(makeContext({ action: 'remove-holiday', id: 'h1' }))
    );
    expect(res.status).toBe(401);
  });
});

describe('closure notices', () => {
  const saved = () => vi.mocked(saveShopStatusConfig).mock.calls.at(-1)![0];
  const closeToday = (extra: Record<string, string>) =>
    POST(
      makeContext({
        action: 'save-override',
        mode: 'closed',
        until: '2027-01-01',
        ...extra,
      })
    );
  const addHoliday = (extra: Record<string, string>) =>
    POST(
      makeContext({
        action: 'add-holiday',
        label: 'New Year',
        type: 'specific',
        date: '2027-01-01',
        ...extra,
      })
    );

  it('keeps words for a close only when "Tell visitors" was ticked', async () => {
    await closeToday({ announce: '', notice: 'Gone fishing.' });
    expect(saved().notice).toBeUndefined();
    await closeToday({ announce: '1', notice: 'Gone fishing.' });
    expect(saved().notice).toBe('Gone fishing.');
    await closeToday({ announce: '1', notice: ' ' });
    expect(saved().notice).toBe('We’re closed today.');
  });

  it('drops the words when going back to the regular hours', async () => {
    await closeToday({ mode: 'auto', announce: '1', notice: 'Gone.' });
    expect(saved().notice).toBeUndefined();
  });

  it('writes a holiday’s words when the box is left blank', async () => {
    await addHoliday({ announce: '1', notice: '' });
    expect(saved().holidays.at(-1)!.notice).toBe(
      'We’re closed Friday, January 1 (New Year).'
    );
  });

  it('cuts long words to the banner’s length', async () => {
    await addHoliday({ announce: '1', notice: 'a'.repeat(300) });
    expect(saved().holidays.at(-1)!.notice).toHaveLength(200);
  });

  it('puts a removed holiday back with its words', async () => {
    await POST(
      makeContext({
        action: 'restore-holiday',
        id: '1',
        label: 'New Year',
        date: '2027-01-01',
        notice: 'Gone.',
      })
    );
    expect(saved().holidays.at(-1)!.notice).toBe('Gone.');
  });
});

describe('update-holiday', () => {
  const saved = () => vi.mocked(saveShopStatusConfig).mock.calls.at(-1)![0];
  const change = (extra: Record<string, string>) =>
    POST(
      makeContext({
        action: 'update-holiday',
        id: 'b',
        label: 'Stocktake',
        type: 'specific',
        date: '2027-02-02',
        ...extra,
      })
    );

  beforeEach(() => {
    vi.mocked(getShopStatusConfig).mockResolvedValue({
      ...baseConfig(),
      holidays: [
        { id: 'a', label: 'One', recurring: '01-01' },
        {
          id: 'b',
          label: 'Two',
          recurring: '02-01',
          open: '11:00',
          close: '15:00',
          notice: 'Old words.',
        },
      ],
    });
  });

  it('replaces that holiday in place and leaves the others', async () => {
    const res = await change({});
    expect(res.headers.get('Location')).toBe(
      '/admin/storefront/hours?saved=holiday'
    );
    // Closed all day now, and no longer announced: nothing old is carried over
    expect(saved().holidays).toEqual([
      { id: 'a', label: 'One', recurring: '01-01' },
      { id: 'b', label: 'Stocktake', date: '2027-02-02' },
    ]);
  });

  it('says a change was refused, not an add', async () => {
    const res = await change({ date: 'soon' });
    expect(res.headers.get('Location')).toBe(
      '/admin/storefront/hours?edit=1&error=invalid-date'
    );
    expect(saveShopStatusConfig).not.toHaveBeenCalled();
  });

  it('does not bring back a holiday removed elsewhere', async () => {
    const res = await change({ id: 'gone' });
    expect(res.headers.get('Location')).toBe(
      '/admin/storefront/hours?removed=holiday'
    );
    expect(saveShopStatusConfig).not.toHaveBeenCalled();
  });
});
