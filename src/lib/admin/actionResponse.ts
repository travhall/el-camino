/**
 * One answer for two callers (plan 246). The order actions (mark shipped, mark
 * picked up, hide) are plain HTML forms that POST and redirect to a banner, and
 * also run in place from the order list through `fetch`. The script asks for
 * JSON with `Accept: application/json`; a form without JavaScript sends the
 * browser default and still gets its redirect. The same decision, said twice.
 */

type Redirect = (location: string) => Response;

export function wantsJson(request: Request): boolean {
  return (request.headers.get('accept') ?? '').includes('application/json');
}

function json(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

/**
 * Redirect to `location` for a form post; for `fetch`, answer `status` with
 * `body` (always carrying `ok`).
 */
export function actionResult(
  request: Request,
  redirect: Redirect,
  location: string,
  status: number,
  body: { ok: boolean; message?: string } & Record<string, unknown>
): Response {
  return wantsJson(request) ? json(status, body) : redirect(location);
}

/** Not signed in: the login page for a form, a 401 for `fetch`. */
export function unauthenticatedResult(
  request: Request,
  redirect: Redirect,
  loginLocation: string
): Response {
  return wantsJson(request)
    ? json(401, {
        ok: false,
        error: 'unauthorized',
        message: 'You are signed out. Reload the page and sign in again.',
      })
    : redirect(loginLocation);
}
