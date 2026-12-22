// @vitest-environment node
/**
 * Video uploads (plan 260): the Cloudinary addresses and signature, and the
 * admin route that signs an upload, with the real session check.
 */
import { createHash } from 'node:crypto';
import type { APIRoute } from 'astro';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { issueSessionToken } from '@/lib/admin/auth';
import {
  cloudinaryConfig,
  POSTER_TRANSFORM,
  posterUrl,
  signParams,
  VIDEO_TRANSFORM,
  videoUrl,
} from '@/lib/posts/cloudinary';
import { POST } from '@/pages/api/admin/video-signature';

const SESSION_SECRET = 'test-secret';
const API_SECRET = 'cloudinary-test-api-secret';

beforeEach(() => {
  vi.stubEnv('ADMIN_SECRET', SESSION_SECRET);
  vi.stubEnv('ADMIN_PASSWORD', 'test-password');
  vi.stubEnv('CLOUDINARY_CLOUD_NAME', 'demo');
  vi.stubEnv('CLOUDINARY_API_KEY', '1234');
  vi.stubEnv('CLOUDINARY_API_SECRET', API_SECRET);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe('cloudinaryConfig', () => {
  it('is the three env vars', () => {
    expect(cloudinaryConfig()).toEqual({
      cloudName: 'demo',
      apiKey: '1234',
      apiSecret: API_SECRET,
    });
  });

  it.each([
    'CLOUDINARY_CLOUD_NAME',
    'CLOUDINARY_API_KEY',
    'CLOUDINARY_API_SECRET',
  ])('is null without %s', (name) => {
    vi.stubEnv(name, '');
    expect(cloudinaryConfig()).toBeNull();
  });
});

describe('signParams', () => {
  // Both examples are from Cloudinary's "authentication signatures" page.
  it('is the SHA-1 of the params with the secret appended', () => {
    expect(signParams({ timestamp: '1315060510' }, 'abcd')).toBe(
      'a21ad0f63beb4de2e5575204b79ab90bffb02c10'
    );
  });

  it('sorts the params by name and joins them with &', () => {
    expect(
      signParams(
        {
          timestamp: '1315060510',
          public_id: 'sample_image',
          eager: 'w_400,h_300,c_pad|w_260,h_200,c_crop',
        },
        'abcd'
      )
    ).toBe('bfd09f95f331f558cbd1320e67aa8d488770583e');
  });
});

describe('delivery addresses', () => {
  it('converts the video to a 1280 wide H.264 MP4', () => {
    expect(VIDEO_TRANSFORM).toBe('c_limit,w_1280/vc_h264,q_auto');
    expect(videoUrl('demo', 'posts/abc')).toBe(
      'https://res.cloudinary.com/demo/video/upload/c_limit,w_1280/vc_h264,q_auto/posts/abc.mp4'
    );
  });

  it('takes the poster from the first frame', () => {
    expect(POSTER_TRANSFORM).toBe('so_0,c_limit,w_1280,q_auto');
    expect(posterUrl('demo', 'posts/abc')).toBe(
      'https://res.cloudinary.com/demo/video/upload/so_0,c_limit,w_1280,q_auto/posts/abc.jpg'
    );
  });
});

describe('POST /api/admin/video-signature', () => {
  let token: string | undefined;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-22T12:00:00.500Z'));
    token = issueSessionToken(SESSION_SECRET, 3600);
  });

  const call = ({
    origin = 'https://example.com',
    accept = 'application/json',
  } = {}) =>
    (POST as APIRoute)({
      request: new Request('https://example.com/api/admin/video-signature', {
        method: 'POST',
        headers: { origin, accept },
      }),
      cookies: { get: () => (token ? { value: token } : undefined) },
      redirect: (location: string) =>
        new Response(null, { status: 302, headers: { Location: location } }),
    } as unknown as Parameters<APIRoute>[0]) as Promise<Response>;

  it('answers 401 when signed out, with nothing signed', async () => {
    token = undefined;

    const response = await call();

    expect(response.status).toBe(401);
    expect(await response.text()).not.toContain('signature');
  });

  it('refuses a request from another site', async () => {
    const response = await call({ origin: 'https://elsewhere.test' });

    expect(response.status).toBe(401);
  });

  it('sends a signed-out form to the login page', async () => {
    token = undefined;

    const response = await call({ accept: 'text/html' });

    expect(response.status).toBe(302);
    expect(response.headers.get('Location')).toContain('/admin/login');
  });

  it('answers 404 when Cloudinary is not set up', async () => {
    vi.stubEnv('CLOUDINARY_API_SECRET', '');

    const response = await call();

    expect(response.status).toBe(404);
    expect((await response.json()).ok).toBe(false);
  });

  it('signs an upload straight to Cloudinary without giving the secret', async () => {
    const response = await call();
    const text = await response.text();

    expect(response.status).toBe(200);
    expect(text).not.toContain(API_SECRET);

    // Both copies are made at upload time: the video and its poster.
    const eager =
      'c_limit,w_1280/vc_h264,q_auto/mp4|so_0,c_limit,w_1280,q_auto/jpg';
    const timestamp = String(Date.parse('2026-12-22T12:00:00Z') / 1000);
    const signed = `eager=${eager}&eager_async=true&folder=posts&timestamp=${timestamp}`;
    expect(JSON.parse(text)).toEqual({
      uploadUrl: 'https://api.cloudinary.com/v1_1/demo/video/upload',
      fields: {
        api_key: '1234',
        timestamp,
        folder: 'posts',
        eager,
        eager_async: 'true',
        signature: createHash('sha1')
          .update(signed + API_SECRET)
          .digest('hex'),
      },
    });
  });
});
