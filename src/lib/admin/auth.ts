// Shared admin auth helpers.
//
// Session token format: `<name>.<iat>.<exp>.<hex-hmac>`, the HMAC covering the first
// three parts, with `<name>` the account's name in base64url (plan 254). The key is
// made from that account's own password, so changing one person's password signs
// out only that person. Tokens issued before accounts existed have no name:
// `<iat>.<exp>.<hex-hmac>`, keyed by ADMIN_PASSWORD, and read as the shared
// "Admin" account, so nobody is signed out when accounts are introduced.
//
// Session token format (original): `<iat>.<exp>.<hex-hmac>` where the HMAC covers `<iat>.<exp>`.
// Including `iat` makes each issued token unique and `exp` bounds its lifetime,
// so a leaked cookie naturally expires instead of being valid forever.
//
// The HMAC key is not just ADMIN_SECRET: it's salted with a fingerprint of the
// current ADMIN_PASSWORD (see `sessionKey`). That binds every issued token to
// the password in effect when it was signed, so changing ADMIN_PASSWORD after
// a suspected compromise invalidates all outstanding sessions — without any
// server-side session store.
//
// Cross-site form posts are already blocked by `SameSite=Strict` on the cookie;
// `assertSameOrigin` adds a second layer that rejects POSTs whose Origin/Referer
// doesn't match the request host.

import type { AstroCookies } from 'astro';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { SHARED_ACCOUNT_NAME, passwordOf } from '@/lib/admin/accounts';

export const ADMIN_COOKIE_NAME = 'admin_session';
// 30 days: the shop's phone stays signed in. A lost phone does too, until that
// person's password changes, which ends their sessions.
export const ADMIN_SESSION_TTL_SECONDS = 60 * 60 * 24 * 30;

function hmac(secret: string, payload: string): string {
  return createHmac('sha256', secret).update(payload).digest('hex');
}

/**
 * Derives the actual HMAC key from ADMIN_SECRET plus a fingerprint of the
 * password of the account the session belongs to. Never logged or exposed: it
 * only ever feeds an HMAC key, so a leaked token or log line reveals nothing
 * about it.
 */
function sessionKey(secret: string, password: string): string {
  const generation = hmac(secret, password);
  return `${secret}.${generation}`;
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

const encodeName = (name: string) =>
  Buffer.from(name, 'utf8').toString('base64url');
const decodeName = (part: string) =>
  Buffer.from(part, 'base64url').toString('utf8');

/**
 * `user` is the account's name; without it the token is the original unnamed
 * kind (the shared ADMIN_PASSWORD). A user with no password on file cannot be
 * issued a session.
 */
export function issueSessionToken(
  secret: string,
  ttlSeconds = ADMIN_SESSION_TTL_SECONDS,
  user?: string
): string {
  const iat = Math.floor(Date.now() / 1000);
  const exp = iat + ttlSeconds;
  if (user === undefined) {
    const payload = `${iat}.${exp}`;
    const key = sessionKey(secret, process.env.ADMIN_PASSWORD ?? '');
    return `${payload}.${hmac(key, payload)}`;
  }
  const password = passwordOf(user);
  if (password === undefined) {
    throw new Error(`issueSessionToken: no account named "${user}"`);
  }
  const payload = `${encodeName(user)}.${iat}.${exp}`;
  return `${payload}.${hmac(sessionKey(secret, password), payload)}`;
}

/** The signed-in account's name, or null when the token is missing, wrong or expired. */
export function sessionUser(
  secret: string,
  token: string | undefined
): string | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 3 && parts.length !== 4) return null;

  const sig = parts[parts.length - 1];
  const signed = parts.slice(0, -1);
  const [iatStr, expStr] = parts.length === 3 ? signed : signed.slice(1);
  const iat = Number(iatStr);
  const exp = Number(expStr);
  if (!Number.isFinite(iat) || !Number.isFinite(exp)) return null;
  if (Math.floor(Date.now() / 1000) >= exp) return null;

  let name = SHARED_ACCOUNT_NAME;
  let password = process.env.ADMIN_PASSWORD ?? '';
  if (parts.length === 4) {
    name = decodeName(parts[0]);
    const known = passwordOf(name);
    if (known === undefined) return null;
    password = known;
  }

  const expected = hmac(sessionKey(secret, password), signed.join('.'));
  return safeEqual(sig, expected) ? name : null;
}

export function verifySessionToken(
  secret: string,
  token: string | undefined
): boolean {
  return sessionUser(secret, token) !== null;
}

/**
 * Who is signed in, for the activity log. Falls back to the shared name rather
 * than failing: the caller has already checked the session.
 */
export function adminUserName(cookies: AstroCookies): string {
  const secret = process.env.ADMIN_SECRET;
  if (!secret) return SHARED_ACCOUNT_NAME;
  return (
    sessionUser(secret, cookies.get(ADMIN_COOKIE_NAME)?.value) ??
    SHARED_ACCOUNT_NAME
  );
}

/**
 * Returns true if the request's Origin (or Referer) matches the request URL host.
 * Used as a defense-in-depth CSRF check on admin mutation routes.
 */
export function assertSameOrigin(request: Request): boolean {
  const url = new URL(request.url);
  const origin = request.headers.get('origin');
  if (origin) {
    try {
      return new URL(origin).host === url.host;
    } catch {
      return false;
    }
  }
  const referer = request.headers.get('referer');
  if (referer) {
    try {
      return new URL(referer).host === url.host;
    } catch {
      return false;
    }
  }
  // No Origin or Referer header on a state-changing request: reject.
  return false;
}

export function isAuthenticated(
  request: Request,
  cookieValue: string | undefined
): boolean {
  const secret = process.env.ADMIN_SECRET;
  if (!secret) return false;
  if (!verifySessionToken(secret, cookieValue)) return false;
  // Same-origin check only applies to state-changing methods.
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    if (!assertSameOrigin(request)) return false;
  }
  return true;
}

/**
 * Convenience wrapper over `isAuthenticated` for admin API routes — reads
 * the session cookie for you.
 */
export function isAdminAuthenticated(
  request: Request,
  cookies: AstroCookies
): boolean {
  return isAuthenticated(request, cookies.get(ADMIN_COOKIE_NAME)?.value);
}

/**
 * Parse a request body as FormData, returning null on failure instead of
 * throwing. Shared by admin API routes that all handle malformed form
 * submissions the same way.
 */
export async function parseAdminFormData(
  request: Request
): Promise<FormData | null> {
  try {
    return await request.formData();
  } catch {
    return null;
  }
}

export function unauthorizedResponse(): Response {
  return new Response(JSON.stringify({ error: 'Unauthorized' }), {
    status: 401,
    headers: { 'Content-Type': 'application/json' },
  });
}
