import type { APIRoute } from 'astro';
import { adminAccounts, matchAccount } from '@/lib/admin/accounts';
import {
  ADMIN_COOKIE_NAME,
  ADMIN_SESSION_TTL_SECONDS,
  assertSameOrigin,
  issueSessionToken,
} from '@/lib/admin/auth';
import { clientIp } from '@/lib/rateLimit';
import { recordActivity } from '@/lib/admin/activityLog';
import {
  clearLoginFailures,
  loginBlockedFor,
  recordLoginFailure,
} from '@/lib/admin/loginAttempts';

function safeRedirectDest(raw: string | null, fallback = '/admin'): string {
  if (!raw) return fallback;
  // Only allow site-relative paths: must start with / and not with //
  // (// would be protocol-relative, treated as absolute by browsers)
  if (raw.startsWith('/') && !raw.startsWith('//')) return raw;
  return fallback;
}

export const POST: APIRoute = async ({ request, cookies, redirect }) => {
  const secret = process.env.ADMIN_SECRET;

  if (!secret || adminAccounts().length === 0) {
    console.error(
      '[admin-auth] ADMIN_SECRET, or both ADMIN_ACCOUNTS and ADMIN_PASSWORD, is not set'
    );
    return new Response('Admin not configured', { status: 503 });
  }

  if (!assertSameOrigin(request)) {
    return new Response('Bad origin', { status: 403 });
  }

  // 8 failed attempts per 15 minutes per client, counted across every instance
  // (src/lib/admin/loginAttempts.ts, plan 255).
  const client = clientIp(request);
  const blockedFor = await loginBlockedFor(client);
  if (blockedFor > 0) {
    return new Response('Too many attempts. Try again later.', {
      status: 429,
      headers: { 'Retry-After': String(blockedFor) },
    });
  }

  let from = '/admin';

  try {
    const formData = await request.formData();
    const submitted = (formData.get('password') as string) ?? '';
    from = safeRedirectDest(formData.get('from') as string | null);

    const account = matchAccount(submitted);
    if (!account) {
      await recordLoginFailure(client);
      return redirect(`/admin/login?from=${encodeURIComponent(from)}&error=1`);
    }

    await clearLoginFailures(client);

    cookies.set(
      ADMIN_COOKIE_NAME,
      issueSessionToken(secret, ADMIN_SESSION_TTL_SECONDS, account.name),
      {
        httpOnly: true,
        secure: true,
        sameSite: 'strict',
        path: '/',
        maxAge: ADMIN_SESSION_TTL_SECONDS,
      }
    );

    await recordActivity(cookies, {
      action: 'login',
      who: account.name,
      summary: 'Signed in',
    });

    return redirect(from);
  } catch (error) {
    console.error('[admin-auth] Login error:', error);
    return redirect(`/admin/login?from=${encodeURIComponent(from)}&error=1`);
  }
};
