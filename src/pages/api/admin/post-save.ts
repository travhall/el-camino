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
    if (found.etag !== etag) return conflict();
    const saved = await savePost(
      { ...found.post, draft: parsed.content },
      etag
    );
    return saved.ok ? json(200, { ok: true, etag: saved.etag }) : conflict();
  } catch (error) {
    console.error(`[posts] Could not save "${id}":`, error);
    return json(503, { ok: false, message: STORE_DOWN });
  }
};
