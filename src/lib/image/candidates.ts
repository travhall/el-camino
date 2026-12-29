// A square photo offered at a few widths, each with its own quality. A card and
// the preload of its photo both build their sets here: if they differ, the first
// photo downloads twice.
import { EnhancedImageOptimizer } from './enhanced-optimizer';

export interface Candidate {
  width: number;
  quality: number;
}

export function squareSources(url: string, candidates: Candidate[]) {
  const sets = candidates.map(({ width, quality }) => ({
    width,
    set: EnhancedImageOptimizer.generateOptimizedSources(url, {
      width,
      height: width,
      quality,
    }),
  }));
  // Not every picture comes in every format: a catalog photo or a video
  // thumbnail has no AVIF of its own
  const srcset = (format: 'avif' | 'webp') =>
    sets[0].set[format]
      ? sets.map(({ width, set }) => `${set[format]} ${width}w`).join(', ')
      : undefined;
  const small = sets[0].set;

  return {
    avif: srcset('avif'),
    webp: srcset('webp'),
    jpeg: sets.map(({ width, set }) => `${set.jpeg} ${width}w`).join(', '),
    src: small.avif || small.webp || small.jpeg,
  };
}
