// src/pages/api/admin/hours.ts
// Admin-only endpoint for saving the weekly business hours schedule.

import type { APIRoute } from 'astro';
import { isAdminAuthenticated, parseAdminFormData } from '@/lib/admin/auth';
import { recordActivity } from '@/lib/admin/activityLog';
import type { ShopHoursEntry } from '@/lib/shopHours';
import { DAYS_OF_WEEK, saveShopHours } from '@/lib/shopHours';
import { closeBeforeOpen } from '@/lib/admin/storefront';

const REDIRECT_BASE = '/admin/storefront/hours';

export const POST: APIRoute = async ({ request, cookies, redirect }) => {
  if (!isAdminAuthenticated(request, cookies)) {
    return redirect(`/admin/login?from=${REDIRECT_BASE}`);
  }

  const body = await parseAdminFormData(request);
  if (!body) return new Response('Invalid form data', { status: 400 });

  const entries: ShopHoursEntry[] = DAYS_OF_WEEK.map((day) => {
    const isOpen = body.get(`isOpen_${day}`) === 'on';
    const open = isOpen
      ? ((body.get(`open_${day}`) as string) ?? '').trim()
      : '';
    const close = isOpen
      ? ((body.get(`close_${day}`) as string) ?? '').trim()
      : '';

    // Validate time format if open
    const timeRx = /^\d{2}:\d{2}$/;
    const validOpen = timeRx.test(open);
    const validClose = timeRx.test(close);

    return {
      day,
      isOpen: isOpen && validOpen && validClose,
      open: validOpen ? open : '',
      close: validClose ? close : '',
    };
  });

  // A day that closes at or before it opens is a typo, not a schedule: say which
  // days, and save nothing, rather than publish hours nobody can be open for.
  const backwards = closeBeforeOpen(entries);
  if (backwards.length > 0) {
    return redirect(
      `${REDIRECT_BASE}?error=close-before-open&days=${encodeURIComponent(backwards.join(','))}`
    );
  }

  await saveShopHours(entries);
  await recordActivity(cookies, {
    action: 'hours.save',
    page: 'hours',
    summary: 'Saved the weekly hours',
  });
  return redirect(`${REDIRECT_BASE}?saved=1`);
};
