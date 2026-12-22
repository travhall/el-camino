// src/pages/api/admin/video-signature.ts
// Auth-gated: signs one video upload that the browser then sends straight to
// Cloudinary. The API secret stays here.
// Not logged: see NO_ACTIVITY in auth-coverage.

import type { APIRoute } from 'astro';
import { unauthenticatedResult } from '@/lib/admin/actionResponse';
import { isAdminAuthenticated } from '@/lib/admin/auth';
import { json, POSTS_LOGIN } from '@/lib/posts/adminRoute';
import {
  cloudinaryConfig,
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
    // Converted after the upload answers. The `/mp4` makes the converted copy
    // the one `videoUrl` asks for.
    eager: `${VIDEO_TRANSFORM}/mp4`,
    eager_async: 'true',
    folder: 'posts',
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
