// src/pages/api/admin/social.ts
// Auth-gated endpoint for managing social links (add / update / remove, and
// restore: the Undo after a remove, which the page runs with `fetch`).

import type { APIRoute } from 'astro';
import { isAdminAuthenticated, parseAdminFormData } from '@/lib/admin/auth';
import {
  actionResult,
  unauthenticatedResult,
} from '@/lib/admin/actionResponse';
import { recordActivity } from '@/lib/admin/activityLog';
import {
  getSocialLinks,
  saveSocialLinks,
  KNOWN_PLATFORMS,
  type SocialLink,
} from '@/lib/socialLinks';

const REDIRECT_BASE = '/admin/storefront/info';
const ALLOWED_URL_SCHEMES = ['https:', 'http:'];

function hasAllowedScheme(url: string): boolean {
  try {
    return ALLOWED_URL_SCHEMES.includes(new URL(url).protocol);
  } catch {
    return false;
  }
}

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

  const action = body.get('action') as string;
  const links = await getSocialLinks();

  if (action === 'add') {
    const platform = ((body.get('platform') as string) ?? '')
      .trim()
      .toLowerCase();
    const url = ((body.get('url') as string) ?? '').trim();
    const icon = KNOWN_PLATFORMS[platform] ?? `uil:${platform}`;

    if (!platform || !url) {
      return redirect(`${REDIRECT_BASE}?error=missing-fields`);
    }

    if (!hasAllowedScheme(url)) {
      return redirect(`${REDIRECT_BASE}?error=invalid-url`);
    }

    // Don't allow duplicate platforms
    if (links.some((l) => l.platform === platform)) {
      return redirect(`${REDIRECT_BASE}?error=duplicate`);
    }

    const newLink: SocialLink = { platform, url, icon };
    await saveSocialLinks([...links, newLink]);
    await recordActivity(cookies, {
      action: 'social.add',
      page: 'info',
      summary: `Added the ${platform} link`,
    });
  } else if (action === 'remove') {
    const platform = ((body.get('platform') as string) ?? '').trim();
    const index = links.findIndex((l) => l.platform === platform);
    if (index === -1) {
      return actionResult(
        request,
        redirect,
        `${REDIRECT_BASE}?saved=social`,
        404,
        {
          ok: false,
          message: 'That profile was already removed.',
        }
      );
    }
    await saveSocialLinks(links.filter((l) => l.platform !== platform));
    await recordActivity(cookies, {
      action: 'social.remove',
      page: 'info',
      summary: `Removed the ${platform} link`,
    });
    return actionResult(
      request,
      redirect,
      `${REDIRECT_BASE}?saved=social`,
      200,
      {
        ok: true,
        removed: { platform, url: links[index].url, index },
      }
    );
  } else if (action === 'restore') {
    const platform = ((body.get('platform') as string) ?? '').trim();
    const url = ((body.get('url') as string) ?? '').trim();
    const index = Number(body.get('index'));

    if (!platform || !hasAllowedScheme(url)) {
      return new Response('Not a social link', { status: 400 });
    }

    const restored = links.filter((l) => l.platform !== platform);
    restored.splice(Number.isInteger(index) ? index : restored.length, 0, {
      platform,
      url,
      icon: KNOWN_PLATFORMS[platform] ?? `uil:${platform}`,
    });
    await saveSocialLinks(restored);
    await recordActivity(cookies, {
      action: 'social.restore',
      page: 'info',
      summary: `Put back the ${platform} link`,
    });
    return actionResult(
      request,
      redirect,
      `${REDIRECT_BASE}?saved=social`,
      200,
      {
        ok: true,
      }
    );
  } else if (action === 'update-url') {
    const platform = ((body.get('platform') as string) ?? '').trim();
    const url = ((body.get('url') as string) ?? '').trim();

    if (!hasAllowedScheme(url)) {
      return redirect(`${REDIRECT_BASE}?error=invalid-url`);
    }

    const updated = links.map((l) =>
      l.platform === platform ? { ...l, url } : l
    );
    await saveSocialLinks(updated);
    await recordActivity(cookies, {
      action: 'social.update',
      page: 'info',
      summary: `Changed the ${platform} link`,
    });
  } else {
    return new Response('Unknown action', { status: 400 });
  }

  return redirect(`${REDIRECT_BASE}?saved=social`);
};
