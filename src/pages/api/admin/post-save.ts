// src/pages/api/admin/post-save.ts
// Auth-gated autosave: writes the draft only, and only over the copy the editor
// last saw. Not logged: see NO_ACTIVITY in auth-coverage.

import { isDeepStrictEqual } from 'node:util';
import type { APIRoute } from 'astro';
import { unauthenticatedResult } from '@/lib/admin/actionResponse';
import { isAdminAuthenticated } from '@/lib/admin/auth';
import {
  json,
  POSTS_LOGIN,
  readJson,
  STORE_DOWN,
} from '@/lib/posts/adminRoute';
import { getPost, savePost } from '@/lib/posts/store';
import { parsePostContent } from '@/lib/posts/validate';

export const POST: APIRoute = async ({ request, cookies, redirect }) => {
  if (!isAdminAuthenticated(request, cookies)) {
    return unauthenticatedResult(request, redirect, POSTS_LOGIN);
  }

  const { id, etag, content } = (await readJson(request)) ?? {};
  if (typeof id !== 'string' || typeof etag !== 'string') {
    return json(422, { ok: false, message: 'Invalid request' });
  }
  const parsed = parsePostContent(content);
  if (!parsed.ok) return json(422, { ok: false, message: parsed.error });

  // A post that is gone is a conflict too: the editor offers to keep a copy.
  const conflict = () => json(409, { ok: false, reason: 'conflict' });
  try {
    const found = await getPost(id);
    if (!found) return conflict();
    // Already stored: the answer to an earlier save was lost on the way back,
    // so a stale etag here is not a conflict.
    if (isDeepStrictEqual(found.post.draft, parsed.content)) {
      return json(200, { ok: true, etag: found.etag });
    }
    // The one change since that etag may be this draft going live: the answer
    // to the publish was lost, and the writer has typed on. Nothing of
    // anyone's is under it.
    const published =
      found.etag !== etag &&
      found.post.publishedFrom === etag &&
      isDeepStrictEqual(found.post.draft, found.post.published);
    if (found.etag !== etag && !published) return conflict();
    const saved = await savePost(
      { ...found.post, draft: parsed.content },
      found.etag
    );
    return saved.ok
      ? json(200, {
          ok: true,
          etag: saved.etag,
          ...(published && { published }),
        })
      : conflict();
  } catch (error) {
    console.error(`[posts] Could not save "${id}":`, error);
    return json(503, { ok: false, message: STORE_DOWN });
  }
};
