/**
 * Admin navigation tree (plan 244).
 *
 * One list drives the top bar, the page-level tabs under it and the browser tab
 * title, so a page cannot be in one and missing from another. Sections are
 * Tyler's jobs (orders, the storefront, content, performance), not the shape of
 * the URL space. Plan 248 moved the old `/admin/settings` and
 * `/admin/notifications` pages under the section they belong to; every old URL
 * is still a 301 stub (a bookmark, or the link inside an email already sent).
 */

export interface NavItem {
  label: string;
  href: string;
  /** Names a live count shown on the tab. Resolved by SectionNav. */
  badge?: 'email-issues';
  /** A page with no tab. It still belongs to the section. */
  hidden?: boolean;
}

export interface NavSection {
  id: string;
  label: string;
  items: NavItem[];
  /** Rendered after the main sections, low-key (developer tools). */
  quiet?: boolean;
}

export const ADMIN_HOME = '/admin';

export const adminSections: NavSection[] = [
  {
    id: 'today',
    label: 'Today',
    items: [
      { label: 'Today', href: ADMIN_HOME },
      { label: 'Recent activity', href: '/admin/activity' },
    ],
  },
  {
    id: 'orders',
    label: 'Orders',
    items: [
      { label: 'To ship', href: '/admin/orders/shipping' },
      { label: 'Pick ups', href: '/admin/orders/pickups' },
      { label: 'Completed', href: '/admin/orders/archive' },
      {
        label: 'Email issues',
        href: '/admin/orders/email-issues',
        badge: 'email-issues',
      },
      { label: 'Back in stock', href: '/admin/orders/back-in-stock' },
    ],
  },
  {
    id: 'storefront',
    label: 'Storefront',
    items: [
      { label: 'Hours and status', href: '/admin/storefront/hours' },
      { label: 'Announcement banner', href: '/admin/storefront/banner' },
      { label: 'Navigation links', href: '/admin/storefront/navigation' },
      { label: 'Shop info', href: '/admin/storefront/info' },
    ],
  },
  {
    id: 'content',
    label: 'Content',
    items: [
      { label: 'Posts', href: '/admin/content/posts' },
      // WordPress helpers the post editor replaces. No tab; the pages stay
      // until WordPress is removed (plan 261).
      {
        label: 'SKU reference',
        href: '/admin/content/sku-reference',
        hidden: true,
      },
      {
        label: 'Event generator',
        href: '/admin/content/event-reference',
        hidden: true,
      },
      { label: 'News setup', href: '/admin/content/news-setup' },
    ],
  },
  {
    id: 'performance',
    label: 'Performance',
    items: [
      { label: 'Overview', href: '/admin/performance' },
      { label: 'Core Web Vitals', href: '/admin/performance/core-vitals' },
      { label: 'Resources', href: '/admin/performance/resources' },
      { label: 'Business impact', href: '/admin/performance/business-impact' },
      { label: 'Competitive intel', href: '/admin/performance/competitive' },
    ],
  },
  {
    id: 'help',
    label: 'Help',
    items: [
      { label: 'Featuring products', href: '/admin/help/products' },
      { label: 'Orders', href: '/admin/help/orders' },
      { label: 'Notifications', href: '/admin/help/notifications' },
      { label: 'Settings', href: '/admin/help/settings' },
      { label: 'Square', href: '/admin/help/square' },
      { label: 'WordPress', href: '/admin/help/wordpress' },
    ],
  },
  {
    id: 'dev',
    label: 'Dev tools',
    quiet: true,
    items: [
      { label: 'WordPress demo', href: '/admin/content/wordpress-demo' },
      { label: 'Style guide', href: '/admin/content/styleguide' },
    ],
  },
];

/** The pages of a section that are offered as tabs. */
export function tabs(section: NavSection): NavItem[] {
  return section.items.filter((item) => !item.hidden);
}

/** The section's own link: its first page. */
export function sectionHref(section: NavSection): string {
  return section.items[0].href;
}

function normalize(pathname: string): string {
  return pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
}

// `/admin` is a prefix of every admin URL, so it only ever matches itself.
function matches(href: string, path: string): boolean {
  if (href === ADMIN_HOME) return path === href;
  return path === href || path.startsWith(`${href}/`);
}

interface Hit {
  section: NavSection;
  item: NavItem;
}

// Longest matching href wins, so `/admin/performance/core-vitals` is the Core
// Web Vitals tab and not the Overview tab (`/admin/performance`).
function find(pathname: string): Hit | undefined {
  const path = normalize(pathname);
  let best: Hit | undefined;
  for (const section of adminSections) {
    for (const item of section.items) {
      if (
        matches(item.href, path) &&
        (!best || item.href.length > best.item.href.length)
      ) {
        best = { section, item };
      }
    }
  }
  return best;
}

export function activeSection(pathname: string): NavSection | undefined {
  return find(pathname)?.section;
}

export function activeItem(pathname: string): NavItem | undefined {
  return find(pathname)?.item;
}

/**
 * Browser-tab title: "Page - Section - El Camino Admin". The section is left out
 * when it would only repeat the page name (Today, or a page named like its
 * section), and for pages outside the tree such as login.
 */
export function pageTitle(title: string, pathname: string): string {
  const section = activeSection(pathname);
  const parts =
    section && section.label !== title ? [title, section.label] : [title];
  return [...parts, 'El Camino Admin'].join(' - ');
}
