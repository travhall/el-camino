// The square photo on a News grid card. The card and the page's preload both
// read this: if they differ, the first photo downloads twice.
import { squareSources } from './candidates';

/** Card width at each breakpoint: the grid in ArticleGrid beside the filters */
export const NEWS_GRID_IMAGE_SIZES =
  '(max-width: 383px) 100vw, (max-width: 639px) 50vw, (max-width: 1023px) 33vw, (max-width: 1279px) 25vw, (max-width: 1535px) 20vw, 16vw';

// The larger photo is for retina screens and is compressed harder, so it weighs
// no more than the smaller one: the screen's density hides the lost detail
const CANDIDATES = [
  { width: 320, quality: 85 },
  { width: 640, quality: 50 },
];

export const newsGridSources = (url: string) => squareSources(url, CANDIDATES);
