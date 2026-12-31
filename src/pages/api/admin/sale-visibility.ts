// src/pages/api/admin/sale-visibility.ts
// Admin-only endpoint for toggling the Sale page nav link visibility.

import type { APIRoute } from 'astro';
import { isAdminAuthenticated, parseAdminFormData } from '@/lib/admin/auth';
import { homePage } from '@/lib/admin/returnPage';
import { recordActivity } from '@/lib/admin/activityLog';
import { setSalePageVisible } from '@/lib/saleVisibility';

const REDIRECT_BASE = '/admin/shop';

export const POST: APIRoute = async ({ request, cookies, redirect }) => {
  if (!isAdminAuthenticated(request, cookies)) {
    return redirect(`/admin/login?from=${REDIRECT_BASE}`);
  }

  const body = await parseAdminFormData(request);
  if (!body) return new Response('Invalid form data', { status: 400 });

  const visible = body.get('salePageVisible') === 'on';
  await setSalePageVisible(visible);
  await recordActivity(cookies, {
    action: 'sale-visibility',
    page: 'navigation',
    summary: `Turned the Sale link ${visible ? 'on' : 'off'}`,
  });

  return redirect(`${homePage(body.get('from')) ?? REDIRECT_BASE}?saved=sale`);
};
