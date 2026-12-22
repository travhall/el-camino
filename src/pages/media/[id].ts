// An uploaded image. The id is a hash of the bytes, so it is cached for good.
import type { APIRoute } from 'astro';
import { readImage } from '@/lib/posts/media';

export const GET: APIRoute = async ({ params }) => {
  let image;
  try {
    image = await readImage(params.id ?? '');
  } catch (error) {
    console.error('[media] Could not read an image:', error);
    return new Response(null, {
      status: 503,
      headers: { 'Cache-Control': 'no-store' },
    });
  }
  if (!image) return new Response(null, { status: 404 });

  return new Response(image.bytes, {
    headers: {
      'Content-Type': image.type,
      'Cache-Control': 'public, max-age=31536000, immutable',
      'Netlify-CDN-Cache-Control': 'public, s-maxage=31536000, durable',
      'X-Content-Type-Options': 'nosniff',
    },
  });
};
