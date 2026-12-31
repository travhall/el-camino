// src/pages/api/admin/banner.ts
// Auth-gated endpoint for saving the announcement banner.

import type { APIRoute } from 'astro';
import { isAdminAuthenticated, parseAdminFormData } from '@/lib/admin/auth';
import { homePage } from '@/lib/admin/returnPage';
import { recordActivity } from '@/lib/admin/activityLog';
import {
  getAnnouncementBanner,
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

  // Shop's text form leaves on and off to its switch, which saves by itself
  const active = body.get('keepActive')
    ? (await getAnnouncementBanner()).active
    : body.get('active') === 'on';

  const home = homePage(body.get('from'));
  const back = home ?? REDIRECT_BASE;

  // A switch on Today or Shop turns the saved banner on or off, nothing else.
  if (home && body.get('only') === 'active') {
    const current = await getAnnouncementBanner();
    if (bannerError({ text: current.text, active })) {
      return redirect(`${back}?error=empty-message`);
    }
    await saveAnnouncementBanner({ ...current, active });
    await recordActivity(cookies, {
      action: 'banner.save',
      page: 'banner',
      summary: `Turned the announcement banner ${active ? 'on' : 'off'}`,
    });
    return redirect(`${home}?saved=banner`);
  }

  const text = ((body.get('text') as string) ?? '').trim();
  const expiresRaw = ((body.get('expiresAt') as string) ?? '').trim();
  const expiresAt = /^\d{4}-\d{2}-\d{2}$/.test(expiresRaw) ? expiresRaw : null;

  if (bannerError({ text, active })) {
    return redirect(`${back}?error=empty-message`);
  }

  const linkUrl = sanitizeLinkUrl((body.get('linkUrl') as string) ?? '');

  const banner: AnnouncementBanner = { text, active, expiresAt, linkUrl };
  await saveAnnouncementBanner(banner);
  await recordActivity(cookies, {
    action: 'banner.save',
    page: 'banner',
    summary: `Saved the announcement banner (${active ? 'on' : 'off'})`,
  });

  return redirect(home ? `${home}?saved=banner` : `${back}?saved=1`);
};
