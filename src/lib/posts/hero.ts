/**
 * The picture at the top of a news post. The page preloads it and the article
 * shows it, so both work it out here.
 */
import { EnhancedImageOptimizer } from '@/lib/image/enhanced-optimizer';
import { extractEmbeddedData, type WordPressPost } from '@/lib/wordpress/types';

export function heroImage(post: WordPressPost) {
  const { featuredMedia } = extractEmbeddedData(post);
  // Optimized through the Netlify Image CDN, with the image's own dimensions so
  // that nothing shifts when it loads.
  // Ours give a size only for a chosen cover. Without one the picture listings
  // borrow is from the text, and at the top it would show twice.
  const borrowed = post.doc && !featuredMedia?.media_details;
  const rawImageUrl = borrowed ? undefined : featuredMedia?.source_url;
  const rawWidth = featuredMedia?.media_details?.width || 900;
  const rawHeight = featuredMedia?.media_details?.height || 900;
  // Capped at 1200px: WordPress originals can be 4000-6000px, a huge intrinsic
  // layout hint that overflows before CSS constrains it.
  const width = Math.min(rawWidth, 1200);
  const height = Math.round(width / (rawWidth / rawHeight));
  const imageSet = rawImageUrl
    ? EnhancedImageOptimizer.generateOptimizedSources(rawImageUrl, {
        width,
        height,
        quality: 75, // Aggressive compression for hero image
        priority: true,
      })
    : null;
  return { rawImageUrl, width, height, imageSet };
}
