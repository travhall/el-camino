// src/pages/api/admin/big-card.ts
// Auth-gated endpoint that gives the home page's big card to a post, or takes
// it away. It does not touch the post, so an editor's autosave cannot clash
// with it.

import type { APIRoute } from 'astro';
import { unauthenticatedResult } from '@/lib/admin/actionResponse';
import { recordActivity } from '@/lib/admin/activityLog';
import { isAdminAuthenticated } from '@/lib/admin/auth';
import { purgePosts } from '@/lib/cache/cdnPurge';
import {
  named,
  POSTS_LOGIN,
  POSTS_PAGE,
  postAction,
  type PostAction,
} from '@/lib/posts/adminRoute';
import { chooseBigCard } from '@/lib/posts/bigCard';
import type { PostRecord } from '@/lib/posts/types';

export const POST: APIRoute = async ({ request, cookies, redirect }) => {
  if (!isAdminAuthenticated(request, cookies)) {
    return unauthenticatedResult(request, redirect, POSTS_LOGIN);
  }

  const choose = async (
    post: PostRecord,
    form: FormData,
    reply: PostAction['reply']
  ): Promise<Response> => {
    if (post.kind === 'page' || post.trashedAt) {
      return reply(422, `${POSTS_PAGE}?error=missing`, {
        ok: false,
        message: 'That cannot be the big card.',
      });
    }
    const on = form.get('on') === '1';
    const live = Boolean(post.published);
    await chooseBigCard({ id: post.id, live }, on);
    await purgePosts();
    const name = named(post.published ?? post.draft);
    await recordActivity(cookies, {
      action: 'post.big-card',
      summary: !on
        ? `Took the big card on home from ${name}`
        : live
          ? `Made ${name} the big card on home`
          : `Set ${name} to be the big card on home once published`,
    });
    return reply(200, `${POSTS_PAGE}?${on ? 'bigcard' : 'nobigcard'}=1`, {
      ok: true,
    });
  };

  return postAction(
    request,
    redirect,
    ({ post, form, reply }) => choose(post, form, reply),
    // The choice is not part of the post, so a newer post is no conflict.
    (found, form, reply) => choose(found.post, form, reply)
  );
};
