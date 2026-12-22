// src/pages/api/admin/post-restore.ts
// Auth-gated endpoint that takes a post out of the trash, as a draft.

import type { APIRoute } from 'astro';
import { unauthenticatedResult } from '@/lib/admin/actionResponse';
import { recordActivity } from '@/lib/admin/activityLog';
import { isAdminAuthenticated } from '@/lib/admin/auth';
import {
  named,
  POSTS_LOGIN,
  POSTS_PAGE,
  postAction,
} from '@/lib/posts/adminRoute';
import { restorePost } from '@/lib/posts/store';

export const POST: APIRoute = async ({ request, cookies, redirect }) => {
  if (!isAdminAuthenticated(request, cookies)) {
    return unauthenticatedResult(request, redirect, POSTS_LOGIN);
  }

  return postAction(
    request,
    redirect,
    async ({ post, etag, reply, refuse }) => {
      const result = await restorePost(post.id, etag);
      if (!result.ok) {
        return refuse(result.reason, 'That post is not in the trash.');
      }

      await recordActivity(cookies, {
        action: 'post.restore',
        summary: `Restored ${named(post.draft)} from the trash`,
      });
      return reply(200, `${POSTS_PAGE}?restored=1`, {
        ok: true,
        etag: result.etag,
      });
    }
  );
};
