// News posts and tags, listed at request time: a post published from the admin
// reaches no build, so `sitemapPages.ts` cannot list it. Named in robots.txt.
import type { APIRoute } from 'astro';
import { getPosts } from '@/lib/content/source';
import { POSTS_TAG } from '@/lib/cache/cdnPurge';
import { ContentUnavailable } from '@/lib/posts/store';
import { SITE_ORIGIN } from '@/lib/siteOrigin';
import { extractEmbeddedData } from '@/lib/wordpress/types';

const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
};

const escape = (text: string) =>
  text.replace(/[&<>]/g, (char) => ESCAPES[char]);

const url = (path: string, modified?: string) => {
  const { href } = new URL(path, SITE_ORIGIN);
  const when = modified ? `<lastmod>${escape(modified)}</lastmod>` : '';
  return `<url><loc>${escape(href)}</loc>${when}</url>`;
};

export const GET: APIRoute = async () => {
  let posts;
  try {
    posts = await getPosts();
  } catch (error) {
    if (!(error instanceof ContentUnavailable)) throw error;
    console.error('[sitemap-news] Could not load the posts:', error);
    return new Response(null, {
      status: 503,
      headers: { 'Cache-Control': 'no-store' },
    });
  }

  const tags = new Set(
    posts.flatMap((post) => extractEmbeddedData(post).tags.map((t) => t.slug))
  );
  const urls = [
    ...posts.map((post) => url(`/news/${post.slug}`, post.modified)),
    ...[...tags].map((slug) => url(`/news/tag/${slug}`)),
  ];

  const headers = new Headers({
    'Content-Type': 'application/xml; charset=utf-8',
    'Cache-Control': 'public, max-age=0, must-revalidate',
  });
  // WordPress answers a failed read with no posts, so none is never cached.
  if (urls.length > 0) {
    headers.set(
      'Netlify-CDN-Cache-Control',
      'public, s-maxage=300, stale-while-revalidate=1800, durable'
    );
    headers.set('Netlify-Cache-Tag', POSTS_TAG);
  } else {
    headers.set('Netlify-CDN-Cache-Control', 'no-store');
  }

  return new Response(
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
      `${urls.join('')}</urlset>\n`,
    { headers }
  );
};
