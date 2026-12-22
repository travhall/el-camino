// src/pages/api/admin/video-signature.ts
// Auth-gated: signs one video upload that the browser then sends straight to
// Cloudinary. The API secret stays here.
// Not logged: see NO_ACTIVITY in auth-coverage.

import { randomUUID } from 'node:crypto';
import type { APIRoute } from 'astro';
import { unauthenticatedResult } from '@/lib/admin/actionResponse';
import { isAdminAuthenticated } from '@/lib/admin/auth';
import { json, POSTS_LOGIN } from '@/lib/posts/adminRoute';
import {
  cloudinaryConfig,
  POSTER_TRANSFORM,
  signParams,
  VIDEO_TRANSFORM,
} from '@/lib/posts/cloudinary';

export const POST: APIRoute = async ({ request, cookies, redirect }) => {
  if (!isAdminAuthenticated(request, cookies)) {
    return unauthenticatedResult(request, redirect, POSTS_LOGIN);
  }

  const config = cloudinaryConfig();
  if (!config) {
    return json(404, { ok: false, message: 'Video uploads are not set up.' });
  }

  const params = {
    // The video and its poster, made after the upload answers. Left to the
    // first visitor, Cloudinary can refuse to convert a large clip. Each
    // entry's extension makes it the copy `videoUrl` or `posterUrl` asks for.
    eager: `${VIDEO_TRANSFORM}/mp4|${POSTER_TRANSFORM}/jpg`,
    eager_async: 'true',
    // Ours to choose, and never over a clip that is already there. Not the
    // `folder` setting, which newer accounts no longer use.
    public_id: `posts/${randomUUID()}`,
    overwrite: 'false',
    // The original is kept from the public: see `delivery` in cloudinary.ts.
    type: 'private',
    timestamp: String(Math.floor(Date.now() / 1000)),
  };
  return json(200, {
    uploadUrl: `https://api.cloudinary.com/v1_1/${config.cloudName}/video/upload`,
    fields: {
      ...params,
      api_key: config.apiKey,
      signature: signParams(params, config.apiSecret),
    },
  });
};
