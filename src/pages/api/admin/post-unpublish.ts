// src/pages/api/admin/post-unpublish.ts
// Auth-gated endpoint that takes a post off the site and keeps its draft. The
// legal pages stay up: without one, the site shows fallback text that is not the
// shop's policy.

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
import { releasingBigCard } from '@/lib/posts/bigCard';
import { unpublishPost } from '@/lib/posts/store';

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
          message: 'This page cannot be unpublished.',
        });
      }
      const result = await releasingBigCard(post.id, () =>
        unpublishPost(post.id, etag)
      );
      if (!result.ok) return refuse(result.reason);

      const indexed = await reindexed(result.indexed);
      await purgePosts();
      await recordActivity(cookies, {
        action: 'post.unpublish',
        summary: `Unpublished ${named(post.published ?? post.draft)}`,
      });
      const behind = indexed ? '' : '&unlisted=1';
      return reply(200, `${editorPage(post.id)}?unpublished=1${behind}`, {
        ok: true,
        etag: result.etag,
        indexed,
      });
    }
  );
};
