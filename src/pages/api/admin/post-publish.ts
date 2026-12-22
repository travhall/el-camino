// src/pages/api/admin/post-publish.ts
// Auth-gated endpoint that puts a post's draft on the site.

import type { APIRoute } from 'astro';
import { unauthenticatedResult } from '@/lib/admin/actionResponse';
import { recordActivity } from '@/lib/admin/activityLog';
import { isAdminAuthenticated } from '@/lib/admin/auth';
import { purgePosts } from '@/lib/cache/cdnPurge';
import {
  editorPage,
  named,
  POSTS_LOGIN,
  postAction,
  reindexed,
} from '@/lib/posts/adminRoute';
import { publishProblems } from '@/lib/posts/publish';
import { publishPost } from '@/lib/posts/store';

export const POST: APIRoute = async ({ request, cookies, redirect }) => {
  if (!isAdminAuthenticated(request, cookies)) {
    return unauthenticatedResult(request, redirect, POSTS_LOGIN);
  }

  return postAction(
    request,
    redirect,
    async ({ post, etag, reply, refuse }) => {
      const page = editorPage(post.id);
      if (post.trashedAt) {
        return reply(422, `${page}?error=trashed`, {
          ok: false,
          message: 'Restore this post before publishing it.',
        });
      }
      const { blocking, warnings } = publishProblems(post.draft);
      if (blocking.length) {
        return reply(422, `${page}?error=incomplete`, {
          ok: false,
          message: blocking.join('. '),
          problems: blocking,
          warnings,
        });
      }

      const result = await publishPost(post.id, etag);
      if (!result.ok) return refuse(result.reason);

      const indexed = await reindexed(result.indexed);
      await purgePosts();
      await recordActivity(cookies, {
        action: 'post.publish',
        summary: `Published ${named(post.draft)}`,
      });
      return reply(200, `${page}?published=1${indexed ? '' : '&unlisted=1'}`, {
        ok: true,
        etag: result.etag,
        warnings,
        indexed,
      });
    }
  );
};
