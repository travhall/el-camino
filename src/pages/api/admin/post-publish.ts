// src/pages/api/admin/post-publish.ts
// Auth-gated endpoint that puts a post's draft on the site.

import { isDeepStrictEqual } from 'node:util';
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
  type PostAction,
} from '@/lib/posts/adminRoute';
import { publishProblems } from '@/lib/posts/publish';
import { getPost, publishPost, type Stored } from '@/lib/posts/store';
import type { PostContent } from '@/lib/posts/types';
import { parsePostContent } from '@/lib/posts/validate';

/** The content the editor meant to publish; null if it did not say. */
function meant(form: FormData): PostContent | null {
  try {
    const parsed = parsePostContent(
      JSON.parse(String(form.get('content') ?? ''))
    );
    return parsed.ok ? parsed.content : null;
  } catch {
    return null;
  }
}

/**
 * The publish went through and its answer was lost, so it is being asked again
 * with the etag from before: the site shows exactly what was meant, and there
 * is nothing left to do but say so. Null for anything else, such as another
 * device's work.
 */
function alreadyLive(
  { post, etag }: Stored,
  content: PostContent | null,
  reply: PostAction['reply']
): Promise<Response> | null {
  if (
    !content ||
    !isDeepStrictEqual(post.published, content) ||
    !isDeepStrictEqual(post.draft, content)
  ) {
    return null;
  }
  return (async () => {
    // The lost try may have got no further than the post itself.
    const indexed = await reindexed(false);
    await purgePosts();
    return reply(
      200,
      `${editorPage(post.id)}?published=1${indexed ? '' : '&unlisted=1'}`,
      { ok: true, etag, warnings: publishProblems(content).warnings, indexed }
    );
  })();
}

export const POST: APIRoute = async ({ request, cookies, redirect }) => {
  if (!isAdminAuthenticated(request, cookies)) {
    return unauthenticatedResult(request, redirect, POSTS_LOGIN);
  }

  return postAction(
    request,
    redirect,
    async ({ post, etag, form, reply, refuse }) => {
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
      if (!result.ok) {
        // The first try may have landed while this one was on its way.
        const now = await getPost(post.id);
        return (
          (now && (await alreadyLive(now, meant(form), reply))) ??
          refuse(result.reason)
        );
      }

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
    },
    (found, form, reply) => alreadyLive(found, meant(form), reply)
  );
};
