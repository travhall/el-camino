// src/pages/api/admin/import-wordpress.ts
// Auth-gated endpoint that copies the WordPress posts and pages into our store.

import type { APIRoute } from 'astro';
import { isAdminAuthenticated } from '@/lib/admin/auth';
import { recordActivity } from '@/lib/admin/activityLog';
import { purgePosts } from '@/lib/cache/cdnPurge';
import {
  importFromWordPress,
  saveImportReport,
} from '@/lib/posts/importWordPress';

const REDIRECT_BASE = '/admin/content/news-setup';

export const POST: APIRoute = async ({ request, cookies, redirect }) => {
  if (!isAdminAuthenticated(request, cookies)) {
    return redirect(`/admin/login?from=${REDIRECT_BASE}`);
  }

  let result;
  try {
    result = await importFromWordPress();
  } catch (error) {
    console.error('[import] The import did not run:', error);
    return redirect(`${REDIRECT_BASE}?error=import`);
  }

  const { created, skipped, problems } = result;
  if (created) await purgePosts();
  await recordActivity(cookies, {
    action: 'posts.import',
    summary: `Imported from WordPress (${created} added, ${skipped} already here, ${problems.length} problem${problems.length === 1 ? '' : 's'})`,
  });

  try {
    await saveImportReport(result);
  } catch (error) {
    console.error('[import] Could not keep the report:', error, problems);
    return redirect(`${REDIRECT_BASE}?error=report`);
  }
  return redirect(`${REDIRECT_BASE}?saved=import`);
};
