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
  saveAnnouncementBanner: vi.fn(),
  sanitizeLinkUrl: vi.fn((url: string) => url.trim()),
}));

vi.mock('@/lib/admin/activityLog', () => ({ recordActivity: vi.fn() }));

import { POST } from '../banner';
import { recordActivity } from '@/lib/admin/activityLog';
import { isAdminAuthenticated } from '@/lib/admin/auth';
import { saveAnnouncementBanner } from '@/lib/announcementBanner';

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
