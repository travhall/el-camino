// src/pages/api/admin/shop-status.ts
// Admin-only endpoint for managing the shop open-status override.
// Handles save-override, add-holiday, remove-holiday and restore-holiday (the
// Undo after a remove, which the page runs with `fetch`).

import type { APIRoute } from 'astro';
import { isAdminAuthenticated, parseAdminFormData } from '@/lib/admin/auth';
import {
  actionResult,
  unauthenticatedResult,
} from '@/lib/admin/actionResponse';
import { homePage } from '@/lib/admin/returnPage';
import { recordActivity } from '@/lib/admin/activityLog';
import type { HolidayEntry } from '@/lib/shopStatus';
import { parseMonthDay, toMonthDay } from '@/lib/admin/storefront';
import { getShopStatusConfig, saveShopStatusConfig } from '@/lib/shopStatus';

const REDIRECT_BASE = '/admin/storefront/hours';

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** A short day's two times, or null unless both are times and in order. */
function shortHours(open: unknown, close: unknown) {
  if (typeof open !== 'string' || typeof close !== 'string') return null;
  if (!TIME.test(open) || !TIME.test(close) || close <= open) return null;
  return { open, close };
}

const kind = (h: { open?: string }) =>
  h.open ? 'the short day' : 'the holiday closure';

export const POST: APIRoute = async ({ request, cookies, redirect }) => {
  if (!isAdminAuthenticated(request, cookies)) {
    return unauthenticatedResult(
      request,
      redirect,
      `/admin/login?from=${REDIRECT_BASE}`
    );
  }

  const body = await parseAdminFormData(request);
  if (!body) return new Response('Invalid form data', { status: 400 });

  const action = (body.get('action') as string)?.trim();
  const config = await getShopStatusConfig();

  // ── save-override ──────────────────────────────────────────────────────────
  if (action === 'save-override') {
    const mode = body.get('mode') as string;
    if (!['auto', 'open', 'closed'].includes(mode)) {
      return new Response('Invalid mode', { status: 400 });
    }
    const until = (body.get('until') as string | null)?.trim() || undefined;

    config.mode = mode as 'auto' | 'open' | 'closed';
    // Clear until when reverting to auto so stale data doesn't linger
    config.until = mode === 'auto' ? undefined : until;

    await saveShopStatusConfig(config);
    await recordActivity(cookies, {
      action: 'shop-status.override',
      page: 'hours',
      summary:
        config.mode === 'auto'
          ? 'Went back to the regular hours'
          : `Forced the shop ${config.mode}${config.until ? ` until ${config.until}` : ''}`,
    });
    // Today and Shop post "Close for today" here and come back. Only those
    // pages are allowed, never a value from the form.
    const to = homePage(body.get('from')) ?? REDIRECT_BASE;
    return redirect(`${to}?saved=override`);
  }

  // ── add-holiday ────────────────────────────────────────────────────────────
  if (action === 'add-holiday') {
    const label = (body.get('label') as string)?.trim();
    const type = (body.get('type') as string)?.trim();
    const dateVal = (body.get('date') as string)?.trim();
    // The form sends a month and a day; "MM-DD" is also accepted as it always was
    let recurringVal = (body.get('recurring') as string)?.trim();
    if (!recurringVal) {
      recurringVal =
        toMonthDay(
          Number(body.get('recurringMonth')),
          Number(body.get('recurringDay'))
        ) ?? '';
    }

    if (!label) {
      return redirect(`${REDIRECT_BASE}?error=missing-label`);
    }

    const entry: HolidayEntry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      label,
    };

    if (body.get('hours') === 'short') {
      const short = shortHours(body.get('open'), body.get('close'));
      if (!short) return redirect(`${REDIRECT_BASE}?error=invalid-hours`);
      Object.assign(entry, short);
    }

    if (type === 'recurring') {
      if (!recurringVal || !parseMonthDay(recurringVal)) {
        return redirect(`${REDIRECT_BASE}?error=invalid-date`);
      }
      entry.recurring = recurringVal;
    } else {
      if (!dateVal || !/^\d{4}-\d{2}-\d{2}$/.test(dateVal)) {
        return redirect(`${REDIRECT_BASE}?error=invalid-date`);
      }
      entry.date = dateVal;
    }

    config.holidays.push(entry);
    await saveShopStatusConfig(config);
    await recordActivity(cookies, {
      action: 'shop-status.add-holiday',
      page: 'hours',
      summary: `Added ${kind(entry)} "${label}"`,
    });
    return redirect(`${REDIRECT_BASE}?saved=holiday`);
  }

  // ── remove-holiday ─────────────────────────────────────────────────────────
  if (action === 'remove-holiday') {
    const id = (body.get('id') as string)?.trim();
    if (!id) return new Response('Missing id', { status: 400 });
    const removed = config.holidays.find((h) => h.id === id);
    const done = `${REDIRECT_BASE}?removed=holiday`;
    if (!removed) {
      return actionResult(request, redirect, done, 404, {
        ok: false,
        message: 'That holiday was already removed.',
      });
    }
    config.holidays = config.holidays.filter((h) => h.id !== id);
    await saveShopStatusConfig(config);
    await recordActivity(cookies, {
      action: 'shop-status.remove-holiday',
      page: 'hours',
      summary: `Removed ${kind(removed)} "${removed.label}"`,
    });
    return actionResult(request, redirect, done, 200, { ok: true, removed });
  }

  // ── restore-holiday ────────────────────────────────────────────────────────
  if (action === 'restore-holiday') {
    const get = (k: string) => ((body.get(k) as string | null) ?? '').trim();
    const [id, label, date, recurring] = [
      'id',
      'label',
      'date',
      'recurring',
    ].map(get);
    const when = /^\d{4}-\d{2}-\d{2}$/.test(date)
      ? { date }
      : parseMonthDay(recurring)
        ? { recurring }
        : null;
    if (!id || !label || !when) {
      return new Response('Not a holiday', { status: 400 });
    }

    config.holidays = [
      ...config.holidays.filter((h) => h.id !== id),
      { id, label, ...when, ...shortHours(get('open'), get('close')) },
    ];
    await saveShopStatusConfig(config);
    await recordActivity(cookies, {
      action: 'shop-status.restore-holiday',
      page: 'hours',
      summary: `Put back ${kind(shortHours(get('open'), get('close')) ?? {})} "${label}"`,
    });
    return actionResult(
      request,
      redirect,
      `${REDIRECT_BASE}?saved=holiday`,
      200,
      { ok: true }
    );
  }

  return new Response('Unknown action', { status: 400 });
};
