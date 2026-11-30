import { expect, type Page } from '@playwright/test';

/**
 * Test-only admin password. Must match ADMIN_PASSWORD in the `webServer.env`
 * block of playwright.stub.config.ts; the stub server never uses real values.
 */
export const ADMIN_TEST_PASSWORD = 'e2e-admin-password';

/**
 * A client address nobody else shares. The login endpoint allows 8 attempts per
 * 15 minutes per client IP (`x-nf-client-connection-ip` is read first), in the
 * memory of a dev server that `reuseExistingServer` keeps alive between runs.
 * A fresh value per login keeps one test's attempts from counting against the
 * next test or the next run.
 */
export function uniqueClientIp(): string {
  return `e2e-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Sign in through the real login endpoint so the browser context holds the
 * session cookie. The cookie is `Secure`; Chromium accepts that on
 * http://localhost.
 *
 * `baseURL` is passed in (the `baseURL` test fixture) because the endpoint
 * rejects a POST without a matching Origin header (CSRF check), and a bare
 * request context does not send one.
 */
export async function loginAsAdmin(
  page: Page,
  baseURL: string,
  from = '/admin'
): Promise<void> {
  const response = await page.request.post('/api/admin-auth', {
    form: { password: ADMIN_TEST_PASSWORD, from },
    headers: {
      Origin: new URL(baseURL).origin,
      'x-nf-client-connection-ip': uniqueClientIp(),
    },
    maxRedirects: 0,
  });

  // Success is a 302 to `from` with the cookie set; failure is a 302 to
  // /admin/login?...&error=1.
  expect(response.status()).toBe(302);
  expect(response.headers()['location']).toBe(from);
}
