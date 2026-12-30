// src/pages/api/admin/post-duplicate.ts
// Auth-gated endpoint that starts a new draft from a post, for one that comes
// round again. The copy is not featured, and the post it came from is not
// touched.

import type { APIRoute } from 'astro';
import { SHARED_ACCOUNT_NAME } from '@/lib/admin/accounts';
import { unauthenticatedResult } from '@/lib/admin/actionResponse';
import { recordActivity } from '@/lib/admin/activityLog';
import { adminUserName, isAdminAuthenticated } from '@/lib/admin/auth';
import {
  editorPage,
  named,
  POSTS_LOGIN,
  POSTS_PAGE,
  postAction,
  STORE_DOWN,
  type PostAction,
} from '@/lib/posts/adminRoute';
import { createPost, type Stored } from '@/lib/posts/store';

/** As long as a title may be: see `validate.ts`. */
const MAX_TITLE = 300;
const MARK = ' (copy)';

export const POST: APIRoute = async ({ request, cookies, redirect }) => {
  if (!isAdminAuthenticated(request, cookies)) {
    return unauthenticatedResult(request, redirect, POSTS_LOGIN);
  }

  const copy = async (
    post: Stored['post'],
    reply: PostAction['reply']
  ): Promise<Response> => {
    if (post.kind === 'page' || post.trashedAt) {
      return reply(422, `${POSTS_PAGE}?error=missing`, {
        ok: false,
        message: 'That cannot be copied.',
      });
    }
    const name = adminUserName(cookies);
    const title = post.draft.title.trim();
    const made = await createPost({
      kind: 'post',
      author: name === SHARED_ACCOUNT_NAME ? 'El Camino' : name,
      content: {
        ...post.draft,
        title: title && title.slice(0, MAX_TITLE - MARK.length) + MARK,
        featured: false,
      },
    });
    if (!made) {
      return reply(503, `${POSTS_PAGE}?error=store`, {
        ok: false,
        message: STORE_DOWN,
      });
    }
    await recordActivity(cookies, {
      action: 'post.duplicate',
      summary: `Copied ${named(post.draft)}`,
    });
    return reply(200, editorPage(made.post.id), {
      ok: true,
      id: made.post.id,
    });
  };

  return postAction(
    request,
    redirect,
    ({ post, reply }) => copy(post, reply),
    // A list drawn before the last save still copies the post as it is now.
    (found, _form, reply) => copy(found.post, reply)
  );
};
