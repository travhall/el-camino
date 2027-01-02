// src/pages/api/admin/post-create.ts
// Auth-gated endpoint that starts a draft, empty or from the content sent (a
// copy kept after a conflict). Not logged: see NO_ACTIVITY in auth-coverage.

import type { APIRoute } from 'astro';
import { SHARED_ACCOUNT_NAME } from '@/lib/admin/accounts';
import { unauthenticatedResult } from '@/lib/admin/actionResponse';
import { adminUserName, isAdminAuthenticated } from '@/lib/admin/auth';
import {
  json,
  POSTS_LOGIN,
  readJson,
  STORE_DOWN,
} from '@/lib/posts/adminRoute';
import { getSections } from '@/lib/posts/sectionStore';
import { createPost } from '@/lib/posts/store';
import type { PostContent } from '@/lib/posts/types';
import { parsePostContent } from '@/lib/posts/validate';

const EMPTY: Omit<PostContent, 'section'> = {
  title: '',
  doc: { type: 'doc', content: [{ type: 'paragraph' }] },
  event: false,
  featured: false,
  tags: [],
  summary: '',
  cover: null,
};

export const POST: APIRoute = async ({ request, cookies, redirect }) => {
  if (!isAdminAuthenticated(request, cookies)) {
    return unauthenticatedResult(request, redirect, POSTS_LOGIN);
  }

  const body = await readJson(request);
  if (!body) return json(422, { ok: false, message: 'Invalid request' });

  let content: PostContent;
  if (body.content === undefined) {
    content = { ...EMPTY, section: (await getSections()).list[0].slug };
  } else {
    const parsed = parsePostContent(body.content);
    if (!parsed.ok) return json(422, { ok: false, message: parsed.error });
    content = parsed.content;
  }

  const name = adminUserName(cookies);
  try {
    const made = await createPost({
      kind: 'post',
      author: name === SHARED_ACCOUNT_NAME ? 'El Camino' : name,
      content,
    });
    if (made) {
      return json(200, { ok: true, id: made.post.id, etag: made.etag });
    }
  } catch (error) {
    console.error('[posts] Could not start a draft:', error);
  }
  return json(503, { ok: false, message: STORE_DOWN });
};
