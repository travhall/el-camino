/**
 * Admin navigation tree (plan 244, four places since plan 264).
 *
 * One list drives the top bar, the phone's bottom bar, the tabs under Orders
 * and the browser tab title, so a page cannot be in one and missing from
 * another. Sections are Tyler's jobs (orders, posts, the shop), not the shape
 * of the URL space. A section's first item is its landing page; a `hidden` page
 * is reached from there and shows a link back to it. Old URLs are still 301
 * stubs (a bookmark, or the link inside an email already sent).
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
      { label: 'Recent activity', href: '/admin/activity', hidden: true },
    ],
  },
  {
    id: 'orders',
    label: 'Orders',
    items: [
      { label: 'To ship', href: '/admin/orders/shipping' },
      { label: 'Pick up', href: '/admin/orders/pickups' },
      { label: 'Waiting', href: '/admin/orders/back-in-stock' },
      { label: 'Done', href: '/admin/orders/archive' },
      {
        label: 'Email issues',
        href: '/admin/orders/email-issues',
        badge: 'email-issues',
      },
      // Reached by pressing Enter in an order list's search box.
      { label: 'Search', href: '/admin/orders/search', hidden: true },
    ],
  },
  {
    id: 'content',
    label: 'Posts',
    items: [
      { label: 'Posts', href: '/admin/content/posts' },
      {
        label: 'News setup',
        href: '/admin/content/news-setup',
        hidden: true,
      },
      // WordPress helpers the post editor replaces; they stay until WordPress
      // is removed (plan 261). News setup links to them.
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
      {
        label: 'Featuring products',
        href: '/admin/help/products',
        hidden: true,
      },
      {
        label: 'Writing in WordPress',
        href: '/admin/help/wordpress',
        hidden: true,
      },
    ],
  },
  {
    id: 'storefront',
    label: 'Shop',
    items: [
      { label: 'Shop', href: '/admin/shop' },
      {
        label: 'Hours and status',
        href: '/admin/storefront/hours',
        hidden: true,
      },
      {
        label: 'Announcement banner',
        href: '/admin/storefront/banner',
        hidden: true,
      },
      { label: 'Shop info', href: '/admin/storefront/info', hidden: true },
      {
        label: 'Site menu',
        href: '/admin/storefront/navigation',
        hidden: true,
      },
      {
        label: 'Adding products in Square',
        href: '/admin/help/square',
        hidden: true,
      },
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

// Longest matching href wins, so a sub-page belongs to the nearest item.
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
