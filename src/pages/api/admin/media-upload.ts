// src/pages/api/admin/media-upload.ts
// Auth-gated: keeps one photo from the post editor and answers with its id.
// Not logged: see NO_ACTIVITY in auth-coverage.

import type { APIRoute } from 'astro';
import { unauthenticatedResult } from '@/lib/admin/actionResponse';
import { isAdminAuthenticated, parseAdminFormData } from '@/lib/admin/auth';
import { json, POSTS_LOGIN, STORE_DOWN } from '@/lib/posts/adminRoute';
import { saveImage, sniffImageType } from '@/lib/posts/media';

/** Netlify's effective limit for a binary request. The editor sends under it. */
const MAX_UPLOAD = 4_500_000;

const tooBig = () =>
  json(413, { ok: false, message: 'That photo is too big to upload.' });
const notPhoto = () =>
  json(415, { ok: false, message: 'That file is not a photo.' });

export const POST: APIRoute = async ({ request, cookies, redirect }) => {
  if (!isAdminAuthenticated(request, cookies)) {
    return unauthenticatedResult(request, redirect, POSTS_LOGIN);
  }

  if (Number(request.headers.get('content-length')) > MAX_UPLOAD) {
    return tooBig();
  }
  const file = (await parseAdminFormData(request))?.get('file');
  if (!(file instanceof File)) return notPhoto();
  if (file.size > MAX_UPLOAD) return tooBig();

  // The bytes say what it is; its name and declared type are not asked.
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!sniffImageType(bytes)) return notPhoto();
  try {
    return json(200, { ok: true, mediaId: await saveImage(bytes) });
  } catch (error) {
    console.error('[posts] Could not keep a photo:', error);
    return json(503, { ok: false, message: STORE_DOWN });
  }
};
