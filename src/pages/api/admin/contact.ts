// src/pages/api/admin/contact.ts
// Auth-gated endpoint for saving contact info.

import type { APIRoute } from 'astro';
import { isAdminAuthenticated, parseAdminFormData } from '@/lib/admin/auth';
import { recordActivity } from '@/lib/admin/activityLog';
import { saveContactInfo, type ContactInfo } from '@/lib/contactInfo';
import { toTelNumber } from '@/lib/phone';

const REDIRECT_BASE = '/admin/storefront/info';

export const POST: APIRoute = async ({ request, cookies, redirect }) => {
  if (!isAdminAuthenticated(request, cookies)) {
    return redirect(`/admin/login?from=${REDIRECT_BASE}`);
  }

  const body = await parseAdminFormData(request);
  if (!body) return new Response('Invalid form data', { status: 400 });

  const get = (k: string) => ((body.get(k) as string) ?? '').trim();

  const phone = get('phone');

  const info: ContactInfo = {
    name: get('name'),
    street: get('street'),
    city: get('city'),
    state: get('state'),
    zip: get('zip'),
    phone,
    phoneRaw: toTelNumber(phone),
    email: get('email'),
  };

  await saveContactInfo(info);
  await recordActivity(cookies, {
    action: 'contact.save',
    page: 'info',
    summary: 'Saved the shop contact details',
  });
  return redirect(`${REDIRECT_BASE}?saved=contact`);
};
