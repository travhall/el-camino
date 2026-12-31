// @vitest-environment node
/** The news setup page's messages, rendered with AstroContainer. */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { Window } from 'happy-dom';

const report = vi.hoisted(() => vi.fn());

vi.mock('@/lib/content/source', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/content/source')>()),
  getNewsSource: async () => 'wordpress',
}));
vi.mock('@/lib/posts/importWordPress', () => ({ readImportReport: report }));
vi.mock('@netlify/blobs', () => ({
  getStore: () => {
    throw new Error('No Blobs in this test');
  },
}));

import { ADMIN_COOKIE_NAME, issueSessionToken } from '@/lib/admin/auth';
import NewsSetup from '@/pages/admin/content/news-setup.astro';

const ran = (problems: { slug: string; reason: string }[]) => ({
  at: '2026-12-22T12:00:00.000Z',
  created: 1,
  skipped: 0,
  problems,
});

const SECRET = 'test-secret';

/** The layout sends anyone without a session to the login page. */
const signedIn = () => ({
  cookie: `${ADMIN_COOKIE_NAME}=${issueSessionToken(SECRET)}`,
});

async function render(query: string) {
  const container = await AstroContainer.create();
  const html = await container.renderToString(NewsSetup, {
    request: new Request(
      `https://example.com/admin/content/news-setup${query}`,
      { headers: signedIn() }
    ),
  });
  const window = new Window();
  window.document.write(html);
  const flashes = (tone: string) =>
    [...window.document.querySelectorAll(`[data-flash="${tone}"]`)].map((el) =>
      el.textContent.replace(/\s+/g, ' ').trim()
    );
  return {
    flashes,
    text: window.document.body.textContent.replace(/\s+/g, ' '),
  };
}

beforeEach(() => {
  // Set here so the result does not depend on what the shell or CI exports.
  vi.stubEnv('ADMIN_SECRET', SECRET);
  vi.stubEnv('ADMIN_PASSWORD', 'test-password');
  report.mockResolvedValue(ran([]));
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('the news setup page', () => {
  it('says Done when the last import had no problems', async () => {
    const { flashes } = await render('?saved=import');
    expect(flashes('success')).toEqual([
      'Imported from WordPress. Nothing needs checking.',
    ]);
    expect(flashes('warning')).toEqual([]);
  });

  it('warns instead, and points to the list, when it had some', async () => {
    report.mockResolvedValue(
      ran([{ slug: 'a-post', reason: 'Invalid title' }])
    );
    const { flashes } = await render('?saved=1');
    expect(flashes('success')).toEqual([]);
    expect(flashes('warning')).toEqual([
      'Done, but the last import left something to check. See the list under “To check” below.',
    ]);
  });

  it('names what keeps the switch from happening', async () => {
    const { flashes } = await render(
      '?error=incomplete&missing=posts,return-policy,nonsense'
    );
    expect(flashes('danger')).toEqual([
      'Not switched. Still missing here: any post, the return-policy page. Import from WordPress and check its list first.',
    ]);
  });

  it('says when the stored posts could not be read', async () => {
    const { flashes } = await render('?error=unreadable');
    expect(flashes('danger')).toEqual([
      'Not switched. The posts stored here could not be read. Try again in a minute.',
    ]);
  });

  it('says that later WordPress edits are not picked up', async () => {
    const { text } = await render('');
    expect(text).toContain(
      'Edits made in WordPress after an import are not picked up, so import just before switching.'
    );
  });
});
