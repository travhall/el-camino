// src/pages/api/admin/news-source.ts
// Auth-gated endpoint for choosing where the public pages read posts from.

import type { APIRoute } from 'astro';
import { isAdminAuthenticated, parseAdminFormData } from '@/lib/admin/auth';
import { recordActivity } from '@/lib/admin/activityLog';
import { purgePosts } from '@/lib/cache/cdnPurge';
import { LEGAL_SLUGS, setNewsSource } from '@/lib/content/source';
import { readIndex } from '@/lib/posts/store';

const REDIRECT_BASE = '/admin/content/news-setup';

/**
 * What the public pages would miss if they read our store now: every post URL
 * would be not found, or a policy page would show built-in text.
 */
async function missingContent(): Promise<string[]> {
  const index = await readIndex();
  const pages = new Set(
    index.filter((entry) => entry.kind === 'page').map((entry) => entry.slug)
  );
  return [
    ...(index.some((entry) => entry.kind === 'post') ? [] : ['posts']),
    ...LEGAL_SLUGS.filter((slug) => !pages.has(slug)),
  ];
}

export const POST: APIRoute = async ({ request, cookies, redirect }) => {
  if (!isAdminAuthenticated(request, cookies)) {
    return redirect(`/admin/login?from=${REDIRECT_BASE}`);
  }

  const body = await parseAdminFormData(request);
  const source = body?.get('source');
  if (source !== 'wordpress' && source !== 'admin') {
    return new Response('Unknown news source', { status: 400 });
  }

  if (source === 'admin') {
    let missing;
    try {
      missing = await missingContent();
    } catch (error) {
      console.error('[content] Could not check the stored posts:', error);
      return redirect(`${REDIRECT_BASE}?error=unreadable`);
    }
    if (missing.length) {
      return redirect(
        `${REDIRECT_BASE}?error=incomplete&missing=${missing.join()}`
      );
    }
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

  return redirect(`${REDIRECT_BASE}?saved=switch`);
};
