// src/pages/api/admin/news-source.ts
// Auth-gated endpoint for choosing where the public pages read posts from.

import type { APIRoute } from 'astro';
import { isAdminAuthenticated, parseAdminFormData } from '@/lib/admin/auth';
import { recordActivity } from '@/lib/admin/activityLog';
import { purgePosts } from '@/lib/cache/cdnPurge';
import { setNewsSource } from '@/lib/content/source';

const REDIRECT_BASE = '/admin/content/news-setup';

export const POST: APIRoute = async ({ request, cookies, redirect }) => {
  if (!isAdminAuthenticated(request, cookies)) {
    return redirect(`/admin/login?from=${REDIRECT_BASE}`);
  }

  const body = await parseAdminFormData(request);
  const source = body?.get('source');
  if (source !== 'wordpress' && source !== 'admin') {
    return new Response('Unknown news source', { status: 400 });
  }

  try {
    await setNewsSource(source);
  } catch (error) {
    console.error('[content] Could not save the news source:', error);
    return redirect(`${REDIRECT_BASE}?error=switch`);
  }
  await purgePosts();
  await recordActivity(cookies, {
    action: 'news.source',
    page: 'news',
    summary:
      source === 'admin'
        ? 'Switched news to the posts stored here'
        : 'Switched news back to WordPress',
  });

  return redirect(`${REDIRECT_BASE}?saved=1`);
};
