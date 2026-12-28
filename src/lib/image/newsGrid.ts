// The square photo on a News grid card. The card and the page's preload both
// read this: if they differ, the first photo downloads twice.
import { EnhancedImageOptimizer } from './enhanced-optimizer';

/** Card width at each breakpoint: the grid in ArticleGrid beside the filters */
export const NEWS_GRID_IMAGE_SIZES =
  '(max-width: 383px) 100vw, (max-width: 639px) 50vw, (max-width: 1023px) 33vw, (max-width: 1279px) 25vw, (max-width: 1535px) 20vw, 16vw';

// The larger photo is for retina screens and is compressed harder, so it weighs
// no more than the smaller one: the screen's density hides the lost detail
const CANDIDATES = [
  { width: 320, quality: 85 },
  { width: 640, quality: 50 },
];

const FORMATS = ['avif', 'webp', 'jpeg'] as const;

export function newsGridSources(url: string) {
  const sets = CANDIDATES.map(({ width, quality }) => ({
    width,
    set: EnhancedImageOptimizer.generateOptimizedSources(url, {
      width,
      height: width,
      quality,
    }),
  }));
  const [avif, webp, jpeg] = FORMATS.map((format) =>
    sets.map(({ width, set }) => `${set[format]} ${width}w`).join(', ')
  );
  const small = sets[0].set;

  return { avif, webp, jpeg, src: small.avif || small.webp || small.jpeg };
}
