// src/pages/api/admin/post-trash.ts
// Auth-gated endpoint that moves a post to the trash, off the site. The legal
// pages cannot be deleted.

import type { APIRoute } from 'astro';
import { unauthenticatedResult } from '@/lib/admin/actionResponse';
import { recordActivity } from '@/lib/admin/activityLog';
import { isAdminAuthenticated } from '@/lib/admin/auth';
import { purgePosts } from '@/lib/cache/cdnPurge';
import {
  editorPage,
  named,
  POSTS_LOGIN,
  POSTS_PAGE,
  postAction,
  reindexed,
} from '@/lib/posts/adminRoute';
import { releasingBigCard } from '@/lib/posts/bigCard';
import { trashPost } from '@/lib/posts/store';

export const POST: APIRoute = async ({ request, cookies, redirect }) => {
  if (!isAdminAuthenticated(request, cookies)) {
    return unauthenticatedResult(request, redirect, POSTS_LOGIN);
  }

  return postAction(
    request,
    redirect,
    async ({ post, etag, reply, refuse }) => {
      if (post.kind === 'page') {
        return reply(422, `${editorPage(post.id)}?error=page`, {
          ok: false,
          message: 'This page cannot be deleted.',
        });
      }
      const result = await releasingBigCard(post.id, () =>
        trashPost(post.id, etag)
      );
      if (!result.ok) return refuse(result.reason);

      const indexed = await reindexed(result.indexed);
      await purgePosts();
      await recordActivity(cookies, {
        action: 'post.trash',
        summary: `Moved ${named(post.draft)} to the trash`,
      });
      const behind = indexed ? '' : '&unlisted=1';
      return reply(200, `${POSTS_PAGE}?trashed=1&id=${post.id}${behind}`, {
        ok: true,
        etag: result.etag,
        indexed,
      });
    }
  );
};
