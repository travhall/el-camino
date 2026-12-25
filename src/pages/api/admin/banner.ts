// src/pages/api/admin/banner.ts
// Auth-gated endpoint for saving the announcement banner.

import type { APIRoute } from 'astro';
import { isAdminAuthenticated, parseAdminFormData } from '@/lib/admin/auth';
import { recordActivity } from '@/lib/admin/activityLog';
import {
  saveAnnouncementBanner,
  sanitizeLinkUrl,
  type AnnouncementBanner,
} from '@/lib/announcementBanner';
import { bannerError } from '@/lib/admin/storefront';

const REDIRECT_BASE = '/admin/storefront/banner';

export const POST: APIRoute = async ({ request, cookies, redirect }) => {
  if (!isAdminAuthenticated(request, cookies)) {
    return redirect(`/admin/login?from=${REDIRECT_BASE}`);
  }

  const body = await parseAdminFormData(request);
  if (!body) return new Response('Invalid form data', { status: 400 });

  const text = ((body.get('text') as string) ?? '').trim();
  const active = body.get('active') === 'on';
  const expiresRaw = ((body.get('expiresAt') as string) ?? '').trim();
  const expiresAt = /^\d{4}-\d{2}-\d{2}$/.test(expiresRaw) ? expiresRaw : null;

  if (bannerError({ text, active })) {
    return redirect(`${REDIRECT_BASE}?error=empty-message`);
  }

  const linkUrl = sanitizeLinkUrl((body.get('linkUrl') as string) ?? '');

  const banner: AnnouncementBanner = { text, active, expiresAt, linkUrl };
  await saveAnnouncementBanner(banner);
  await recordActivity(cookies, {
    action: 'banner.save',
    page: 'banner',
    summary: `Saved the announcement banner (${active ? 'on' : 'off'})`,
  });

  return redirect(`${REDIRECT_BASE}?saved=1`);
};
