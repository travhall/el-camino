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

vi.mock('@/lib/announcementBanner', () => ({
  getAnnouncementBanner: vi.fn(),
  saveAnnouncementBanner: vi.fn(),
  sanitizeLinkUrl: vi.fn((url: string) => url.trim()),
}));

vi.mock('@/lib/admin/activityLog', () => ({ recordActivity: vi.fn() }));

import { POST } from '../banner';
import { recordActivity } from '@/lib/admin/activityLog';
import { isAdminAuthenticated } from '@/lib/admin/auth';
import {
  getAnnouncementBanner,
  saveAnnouncementBanner,
} from '@/lib/announcementBanner';

const URL_BASE = 'https://example.com/api/admin/banner';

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

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(isAdminAuthenticated).mockReturnValue(true);
});

describe('POST /api/admin/banner', () => {
  it('records who saved it, and not when it was refused (plan 253)', async () => {
    vi.mocked(isAdminAuthenticated).mockReturnValue(false);
    await POST(makeContext({ text: 'Sale!' }));
    expect(recordActivity).not.toHaveBeenCalled();

    vi.mocked(isAdminAuthenticated).mockReturnValue(true);
    await POST(makeContext({ text: 'Sale!', active: 'on' }));
    expect(recordActivity).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        action: 'banner.save',
        page: 'banner',
        summary: 'Saved the announcement banner (on)',
      })
    );
  });

  it('redirects to login when not authenticated', async () => {
    vi.mocked(isAdminAuthenticated).mockReturnValue(false);
    const res = await POST(makeContext({ text: 'Sale!' }));
    expect(res.status).toBe(302);
    expect(res.headers.get('Location')).toContain('/admin/login');
  });

  it('saves the banner and redirects with saved=1 on success', async () => {
    vi.mocked(saveAnnouncementBanner).mockResolvedValue(undefined);
    const res = await POST(
      makeContext({ text: 'Big sale!', active: 'on', expiresAt: '2026-12-31' })
    );
    expect(saveAnnouncementBanner).toHaveBeenCalledWith({
      text: 'Big sale!',
      active: true,
      expiresAt: '2026-12-31',
      linkUrl: '',
    });
    expect(res.status).toBe(302);
    expect(res.headers.get('Location')).toContain('saved=1');
  });

  it('saves with active=false when the checkbox is absent', async () => {
    vi.mocked(saveAnnouncementBanner).mockResolvedValue(undefined);
    await POST(makeContext({ text: 'Hello' }));
    expect(saveAnnouncementBanner).toHaveBeenCalledWith(
      expect.objectContaining({ active: false })
    );
  });

  it('sets expiresAt to null when the date format is invalid', async () => {
    vi.mocked(saveAnnouncementBanner).mockResolvedValue(undefined);
    await POST(
      makeContext({ text: 'Hello', active: 'on', expiresAt: 'not-a-date' })
    );
    expect(saveAnnouncementBanner).toHaveBeenCalledWith(
      expect.objectContaining({ expiresAt: null })
    );
  });

  it('sets expiresAt to null when the field is absent', async () => {
    vi.mocked(saveAnnouncementBanner).mockResolvedValue(undefined);
    await POST(makeContext({ text: 'Hello' }));
    expect(saveAnnouncementBanner).toHaveBeenCalledWith(
      expect.objectContaining({ expiresAt: null })
    );
  });
});

describe('POST /api/admin/banner, on with no message', () => {
  it('saves nothing and says why', async () => {
    const res = await POST(makeContext({ text: '   ', active: 'on' }));
    expect(res.headers.get('Location')).toBe(
      '/admin/storefront/banner?error=empty-message'
    );
    expect(saveAnnouncementBanner).not.toHaveBeenCalled();
    expect(recordActivity).not.toHaveBeenCalled();
  });

  it('still saves an empty banner that is off', async () => {
    const res = await POST(makeContext({ text: '' }));
    expect(res.headers.get('Location')).toBe(
      '/admin/storefront/banner?saved=1'
    );
    expect(saveAnnouncementBanner).toHaveBeenCalled();
  });
});

describe('POST /api/admin/banner from Today', () => {
  const saved = {
    text: 'Jam Saturday',
    active: false,
    expiresAt: '2027-01-10',
    linkUrl: '/news',
  };

  it('switches the saved banner and changes nothing else', async () => {
    vi.mocked(getAnnouncementBanner).mockResolvedValue(saved);
    const res = await POST(
      makeContext({ from: '/admin', only: 'active', active: 'on' })
    );
    expect(saveAnnouncementBanner).toHaveBeenCalledWith({
      ...saved,
      active: true,
    });
    expect(res.headers.get('Location')).toBe('/admin?saved=banner');
    expect(recordActivity).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        summary: 'Turned the announcement banner on',
      })
    );
  });

  it('will not switch on a banner with no message', async () => {
    vi.mocked(getAnnouncementBanner).mockResolvedValue({ ...saved, text: '' });
    const res = await POST(
      makeContext({ from: '/admin', only: 'active', active: 'on' })
    );
    expect(saveAnnouncementBanner).not.toHaveBeenCalled();
    expect(res.headers.get('Location')).toContain('error=empty-message');
  });
});

describe('POST /api/admin/banner from Shop', () => {
  it('saves the whole form and comes back to Shop', async () => {
    const res = await POST(
      makeContext({ from: '/admin/shop', text: 'Jam', linkUrl: '/news' })
    );
    expect(saveAnnouncementBanner).toHaveBeenCalledWith({
      text: 'Jam',
      active: false,
      expiresAt: null,
      linkUrl: '/news',
    });
    expect(res.headers.get('Location')).toBe('/admin/shop?saved=banner');
  });

  it('comes back to Shop when switched on with no message', async () => {
    const res = await POST(
      makeContext({ from: '/admin/shop', text: '', active: 'on' })
    );
    expect(res.headers.get('Location')).toBe('/admin/shop?error=empty-message');
  });
});
