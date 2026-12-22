import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('astro:middleware', () => ({
  defineMiddleware: (fn: unknown) => fn,
}));

// Signed in, so the admin cases below reach the page and its headers
vi.mock('@/lib/admin/auth', () => ({
  ADMIN_COOKIE_NAME: 'admin_session',
  verifySessionToken: () => true,
}));

import { onRequest } from '@/middleware';

type Handler = (
  ctx: Record<string, unknown>,
  next: () => Promise<Response>
) => Promise<Response>;

async function run(url: string) {
  const ctx = {
    url: new URL(url),
    cookies: { get: () => undefined },
    redirect: (to: string) =>
      new Response(null, { status: 302, headers: { location: to } }),
    locals: {} as Record<string, unknown>,
  };
  return (onRequest as unknown as Handler)(ctx, async () => new Response('ok'));
}

describe('middleware X-Robots-Tag', () => {
  it('sends noindex on the staging host', async () => {
    const res = await run('https://elcaminoskateshop.netlify.app/shop/all');
    expect(res.headers.get('X-Robots-Tag')).toBe('noindex, nofollow');
  });

  it('sends noindex on a deploy preview host', async () => {
    const res = await run(
      'https://deploy-preview-4--elcaminoskateshop.netlify.app/'
    );
    expect(res.headers.get('X-Robots-Tag')).toBe('noindex, nofollow');
  });

  it('sends no robots header on the canonical host', async () => {
    const res = await run('https://www.elcaminoskateshop.com/shop/all');
    expect(res.headers.get('X-Robots-Tag')).toBeNull();
  });

  it('still sets the CSP header', async () => {
    const res = await run('https://www.elcaminoskateshop.com/');
    expect(res.headers.get('Content-Security-Policy')).toContain(
      "default-src 'self'"
    );
  });
});

describe('middleware CSP frame-src', () => {
  it('allows the post embed players', async () => {
    const res = await run('https://www.elcaminoskateshop.com/news');
    const frameSrc = res.headers
      .get('Content-Security-Policy')
      ?.split('; ')
      .find((directive) => directive.startsWith('frame-src '))
      ?.split(' ');
    expect(frameSrc).toEqual(
      expect.arrayContaining([
        'https://player.vimeo.com',
        'https://www.instagram.com',
        'https://www.tiktok.com',
      ])
    );
  });
});

describe('middleware CSP media-src', () => {
  it('lets uploaded clips play from Cloudinary, and from nowhere else', async () => {
    const res = await run('https://www.elcaminoskateshop.com/news/a-post');
    expect(res.headers.get('Content-Security-Policy')?.split('; ')).toContain(
      "media-src 'self' https://res.cloudinary.com"
    );
  });
});

describe('middleware admin caching (plan 247)', () => {
  beforeEach(() => {
    vi.stubEnv('ADMIN_SECRET', 'test-secret');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('marks admin pages, the login page and admin endpoints private and uncacheable', async () => {
    for (const path of [
      '/admin',
      '/admin/orders/shipping',
      '/admin/login',
      '/api/admin/mark-shipped',
    ]) {
      const res = await run(`https://www.elcaminoskateshop.com${path}`);
      expect(res.headers.get('Cache-Control'), path).toBe('private, no-store');
    }
  });

  it('never adds a CDN cache header to admin', async () => {
    const res = await run('https://www.elcaminoskateshop.com/admin/login');
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    expect(res.headers.get('Netlify-CDN-Cache-Control')).toBeNull();
  });

  it('leaves a page that chose its own policy alone', async () => {
    const ctx = {
      url: new URL('https://www.elcaminoskateshop.com/admin/login'),
      cookies: { get: () => undefined },
      redirect: () => new Response(null, { status: 302 }),
      locals: {} as Record<string, unknown>,
    };
    const res = await (onRequest as unknown as Handler)(
      ctx,
      async () =>
        new Response('ok', { headers: { 'Cache-Control': 'no-cache' } })
    );
    expect(res.headers.get('Cache-Control')).toBe('no-cache');
  });

  it('does not touch public pages', async () => {
    const res = await run('https://www.elcaminoskateshop.com/shop/all');
    expect(res.headers.get('Cache-Control')).toBeNull();
  });
});
