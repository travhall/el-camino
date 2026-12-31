import { describe, it, expect, vi, beforeEach } from 'vitest';

const loadStorefront = vi.fn();
const getShopHoursRaw = vi.fn();
const getAnnouncementBanner = vi.fn();
const getContactInfo = vi.fn();
const getSocialLinks = vi.fn();

vi.mock('@/lib/admin/today', () => ({
  loadStorefront,
  settle: async (work: () => Promise<unknown>) => {
    try {
      return { ok: true, value: await work() };
    } catch {
      return { ok: false };
    }
  },
}));
vi.mock('@/lib/shopHours', async (orig) => ({
  ...(await orig<typeof import('@/lib/shopHours')>()),
  getShopHoursRaw,
}));
vi.mock('@/lib/announcementBanner', () => ({ getAnnouncementBanner }));
vi.mock('@/lib/contactInfo', () => ({ getContactInfo }));
vi.mock('@/lib/socialLinks', () => ({ getSocialLinks }));

const { loadShopScreen, weekRows } = await import('../shopScreens');

beforeEach(() => {
  loadStorefront.mockReset().mockResolvedValue({ ok: true, value: {} });
  getShopHoursRaw.mockReset().mockResolvedValue([
    { day: 'Monday', isOpen: false, open: '', close: '' },
    { day: 'Tuesday', isOpen: true, open: '11:00', close: '19:00' },
  ]);
  getAnnouncementBanner.mockReset().mockResolvedValue({ text: 'Jam' });
  getContactInfo.mockReset().mockResolvedValue({ street: '1 Test St' });
  getSocialLinks.mockReset().mockResolvedValue([{}, {}]);
});

describe('weekRows', () => {
  it('gives each day its hours, or says closed', async () => {
    expect(weekRows(await getShopHoursRaw())).toEqual([
      { day: 'Monday', hours: 'Closed' },
      { day: 'Tuesday', hours: '11am to 7pm' },
    ]);
  });
});

describe('loadShopScreen', () => {
  it('reads everything the page shows', async () => {
    const screen = await loadShopScreen();
    expect(screen.socials).toEqual({ ok: true, value: 2 });
    expect(screen.banner).toEqual({ ok: true, value: { text: 'Jam' } });
    expect(screen.week.ok && screen.contact.ok).toBe(true);
  });

  it('keeps the rest when one source cannot be read', async () => {
    getAnnouncementBanner.mockRejectedValue(new Error('Blobs down'));
    getSocialLinks.mockRejectedValue(new Error('Blobs down'));
    const screen = await loadShopScreen();
    expect(screen.banner).toEqual({ ok: false });
    expect(screen.socials).toEqual({ ok: false });
    expect(screen.contact.ok).toBe(true);
  });
});
