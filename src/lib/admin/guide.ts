/**
 * The user guide (`/admin/guide`): its chapters, and where each screen's "?"
 * lands in it. The words are in src/components/admin/guide/, one file a
 * chapter; the pictures are in src/assets/guide/. When a screen changes, change
 * its chapter, then remake the PDF (`scripts/guide-pdf.mjs`).
 */
export const GUIDE = '/admin/guide';

export const CHAPTERS = [
  { id: 'start', title: 'Start here' },
  { id: 'today', title: 'Today' },
  { id: 'orders', title: 'Orders' },
  { id: 'posts', title: 'Posts' },
  { id: 'inside-a-post', title: 'Inside a post' },
  { id: 'posts-on-the-site', title: 'How posts show up' },
  { id: 'shop', title: 'Shop' },
  { id: 'square', title: 'Products in Square' },
  { id: 'how-do-i', title: 'How do I...' },
] as const;

export type ChapterId = (typeof CHAPTERS)[number]['id'];

/** Screen to the heading that explains it. */
const ANCHORS: Record<string, string> = {
  '/admin': 'today',
  '/admin/activity': 'activity',
  '/admin/orders/shipping': 'to-ship',
  '/admin/orders/pickups': 'pick-up',
  '/admin/orders/back-in-stock': 'waiting',
  '/admin/orders/archive': 'done',
  '/admin/orders/search': 'find-order',
  '/admin/content/posts': 'posts',
  '/admin/content/sections': 'sections',
  '/admin/shop': 'shop',
  '/admin/storefront/hours': 'hours',
  '/admin/storefront/banner': 'banner',
  '/admin/storefront/info': 'shop-info',
  '/admin/storefront/policies': 'policies',
};

/** The part of the guide about one screen; the whole guide if it has none. */
export function guideFor(pathname: string): string {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  const anchor =
    ANCHORS[path] ??
    (path.startsWith('/admin/content/posts/') ? 'inside-a-post' : null);
  return anchor ? `${GUIDE}#${anchor}` : GUIDE;
}
