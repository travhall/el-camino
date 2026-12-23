// src/pages/api/admin/post-discard.ts
// Auth-gated endpoint that throws away unpublished changes to a published post.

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
import { discardDraft } from '@/lib/posts/store';

export const POST: APIRoute = async ({ request, cookies, redirect }) => {
  if (!isAdminAuthenticated(request, cookies)) {
    return unauthenticatedResult(request, redirect, POSTS_LOGIN);
  }

  return postAction(
    request,
    redirect,
    async ({ post, etag, reply, refuse }) => {
      const result = await discardDraft(post.id, etag);
      if (!result.ok) {
        return refuse(result.reason, 'There is no published version to go to.');
      }

      await recordActivity(cookies, {
        action: 'post.discard',
        summary: `Discarded the unpublished changes to ${named(post.published ?? post.draft)}`,
      });
      return reply(200, `${editorPage(post.id)}?discarded=1`, {
        ok: true,
        etag: result.etag,
      });
    }
  );
};
