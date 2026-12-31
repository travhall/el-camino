import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/admin/auth', () => ({
  isAdminAuthenticated: vi.fn().mockReturnValue(true),
}));
vi.mock('@/lib/posts/importWordPress', () => ({
  importFromWordPress: vi.fn(),
  saveImportReport: vi.fn(),
}));
vi.mock('@/lib/cache/cdnPurge', () => ({ purgePosts: vi.fn() }));
vi.mock('@/lib/admin/activityLog', () => ({ recordActivity: vi.fn() }));

import { POST } from '../import-wordpress';
import { recordActivity } from '@/lib/admin/activityLog';
import { isAdminAuthenticated } from '@/lib/admin/auth';
import { purgePosts } from '@/lib/cache/cdnPurge';
import {
  importFromWordPress,
  saveImportReport,
} from '@/lib/posts/importWordPress';

type Context = Parameters<typeof POST>[0];

const call = () =>
  POST({
    request: new Request('https://example.com/api/admin/import-wordpress', {
      method: 'POST',
    }),
    cookies: {},
    redirect: (url: string) =>
      new Response(null, { status: 302, headers: { Location: url } }),
  } as unknown as Context);

const PAGE = '/admin/content/news-setup';
const report = {
  created: 2,
  skipped: 1,
  problems: [{ slug: 'a', reason: 'b' }],
};

const location = async () => (await call()).headers.get('Location');

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(isAdminAuthenticated).mockReturnValue(true);
  vi.mocked(importFromWordPress).mockResolvedValue(report);
  vi.mocked(saveImportReport).mockResolvedValue(undefined);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('POST /api/admin/import-wordpress', () => {
  it('does nothing without a session', async () => {
    vi.mocked(isAdminAuthenticated).mockReturnValue(false);
    expect(await location()).toBe(`/admin/login?from=${PAGE}`);
    expect(importFromWordPress).not.toHaveBeenCalled();
    expect(recordActivity).not.toHaveBeenCalled();
  });

  it('imports, keeps the report, purges and records it', async () => {
    expect(await location()).toBe(`${PAGE}?saved=import`);
    expect(saveImportReport).toHaveBeenCalledWith(report);
    expect(purgePosts).toHaveBeenCalled();
    expect(recordActivity).toHaveBeenCalledWith(expect.anything(), {
      action: 'posts.import',
      summary: 'Imported from WordPress (2 added, 1 already here, 1 problem)',
    });
  });

  it('does not purge when nothing was added', async () => {
    vi.mocked(importFromWordPress).mockResolvedValue({
      created: 0,
      skipped: 3,
      problems: [],
    });
    await call();
    expect(purgePosts).not.toHaveBeenCalled();
  });

  it('says so when WordPress could not be read', async () => {
    vi.mocked(importFromWordPress).mockRejectedValue(new Error('down'));
    expect(await location()).toBe(`${PAGE}?error=import`);
    expect(recordActivity).not.toHaveBeenCalled();
  });

  it('says so when the report could not be kept', async () => {
    vi.mocked(saveImportReport).mockRejectedValue(new Error('down'));
    expect(await location()).toBe(`${PAGE}?error=report`);
    expect(recordActivity).toHaveBeenCalled(); // the import did happen
  });
});
