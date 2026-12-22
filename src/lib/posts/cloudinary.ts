/**
 * Cloudinary keeps the videos in posts (plan 260). The browser sends the file
 * straight there with fields we sign, and the post stores only the public id.
 * Server only: `signParams` needs the API secret.
 */
import { createHash } from 'node:crypto';

/** Null unless all three are set: video uploads are then switched off. */
export function cloudinaryConfig() {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;
  return cloudName && apiKey && apiSecret
    ? { cloudName, apiKey, apiSecret }
    : null;
}

/**
 * Cloudinary's upload signature: `name=value` pairs sorted by name, joined with
 * `&`, the secret appended, hashed with SHA-1.
 */
export function signParams(
  params: Record<string, string>,
  secret: string
): string {
  const joined = Object.keys(params)
    .sort()
    .map((name) => `${name}=${params[name]}`)
    .join('&');
  return createHash('sha1')
    .update(joined + secret)
    .digest('hex');
}

/**
 * H.264, neither side over 1280, never scaled up. The height cap is what shrinks
 * an upright phone clip. These are part of each delivery address: changing them
 * asks for copies that were never made.
 */
export const VIDEO_TRANSFORM = 'c_limit,w_1280,h_1280/vc_h264,q_auto';
export const POSTER_TRANSFORM = 'so_0,c_limit,w_1280,h_1280,q_auto';

// Clips are uploaded as `private`: Cloudinary then gives out the original,
// which can say where it was filmed, only to a signed address. The converted
// copies below are public.
const delivery = (cloud: string) =>
  `https://res.cloudinary.com/${cloud}/video/private`;

export const videoUrl = (cloud: string, publicId: string) =>
  `${delivery(cloud)}/${VIDEO_TRANSFORM}/${publicId}.mp4`;

/** The first frame as a picture. */
export const posterUrl = (cloud: string, publicId: string) =>
  `${delivery(cloud)}/${POSTER_TRANSFORM}/${publicId}.jpg`;
