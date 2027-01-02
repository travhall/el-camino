/**
 * The picture at the top of a news post. The page preloads it and the article
 * shows it, so both work it out here.
 */
import { EnhancedImageOptimizer } from '@/lib/image/enhanced-optimizer';
import type { Article } from '@/lib/content/types';

export function heroImage({ image }: Pick<Article, 'image'>) {
  // Only a chosen cover has a size. Without one the picture listings borrow is
  // from the text, and at the top it would show twice.
  const rawImageUrl = image?.size && image.url;
  // The image's own dimensions, so that nothing shifts when it loads, capped: a
  // huge intrinsic size overflows before CSS constrains it.
  const raw = image?.size ?? { width: 900, height: 900 };
  const width = Math.min(raw.width, 1200);
  const height = Math.round(width / (raw.width / raw.height));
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
