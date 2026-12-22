// src/pages/api/admin/post-version-restore.ts
// Auth-gated endpoint that puts an earlier published version into the draft.

import type { APIRoute } from 'astro';
import { unauthenticatedResult } from '@/lib/admin/actionResponse';
import { recordActivity } from '@/lib/admin/activityLog';
import { isAdminAuthenticated } from '@/lib/admin/auth';
import {
  editorPage,
  named,
  POSTS_LOGIN,
  postAction,
} from '@/lib/posts/adminRoute';
import { restoreVersion } from '@/lib/posts/store';

export const POST: APIRoute = async ({ request, cookies, redirect }) => {
  if (!isAdminAuthenticated(request, cookies)) {
    return unauthenticatedResult(request, redirect, POSTS_LOGIN);
  }

  return postAction(
    request,
    redirect,
    async ({ post, etag, form, reply, refuse }) => {
      const at = String(form.get('at') ?? '');
      const result = await restoreVersion(post.id, at, etag);
      if (!result.ok) {
        return refuse(result.reason, 'That version is not there any more.');
      }

      await recordActivity(cookies, {
        action: 'post.version-restore',
        summary: `Restored an earlier version of ${named(post.draft)} into the draft`,
      });
      return reply(200, `${editorPage(post.id)}?restored=1`, {
        ok: true,
        etag: result.etag,
      });
    }
  );
};
