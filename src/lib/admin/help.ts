/**
 * The "?" at the top of an admin screen: a few lines on what the screen does.
 * It replaced the Help pages (plan 264). Keep each line true to the buttons.
 */

export interface Help {
  title: string;
  lines: string[];
}

const HIDE =
  'Hide takes an order off the list without changing Square. Done → Hidden orders brings it back.';

const HELP: Record<string, Help> = {
  '/admin': {
    title: 'Today',
    lines: [
      'What needs you first, then what customers see right now.',
      'To do lists failed emails, orders to ship or hand over, and sizes that are back.',
      'Orders and failed emails open here. For an email: Send again, or Mark as handled to clear it without sending.',
      'The Email button on a size sends to everyone waiting on it.',
      'Close for today closes the shop on the site, after asking. The switches change the site at once.',
    ],
  },
  '/admin/orders/shipping': {
    title: 'To ship',
    lines: [
      'Every paid order waiting to ship. Tap one to open its slip.',
      'Add the tracking number if you have one, then Mark shipped and email.',
      'Paste the tracking number first and USPS, UPS or FedEx fill in by themselves.',
      'Press Enter to search every list. Print slips prints the orders showing.',
      HIDE,
    ],
  },
  '/admin/orders/pickups': {
    title: 'Pick up',
    lines: [
      'Every paid order waiting to be picked up.',
      'Send ready email tells the customer it is ready: press it once bagged. Nothing sends it by itself. The order stays on the list.',
      'After that the same button is Send reminder, for an order still waiting.',
      'Mark as picked up takes it off the list. No email is sent.',
      HIDE,
    ],
  },
  '/admin/orders/search': {
    title: 'Search',
    lines: [
      'Looks through To ship, Pick up and Done by name, email, phone, order number or item.',
      'A row here does the same things as on its own list.',
    ],
  },
  '/admin/orders/archive': {
    title: 'Done',
    lines: [
      'The last 50 finished orders, shipped and picked up.',
      'Open a shipped order to fix its tracking number. Update and email also sends it to the customer.',
      'Hidden orders are at the bottom, with Show again.',
    ],
  },
  '/admin/orders/back-in-stock': {
    title: 'Waiting',
    lines: [
      'Who asked to hear when a size is back.',
      'Open a size to email the people waiting on it. The button stays off until Square shows stock.',
      'Stop waiting clears the list without emailing anyone. You have a few seconds to undo.',
    ],
  },
  '/admin/content/posts': {
    title: 'Posts',
    lines: [
      'Posts for the News page. New post starts one.',
      'A draft saves as you write. Nothing is public until you publish it.',
      'The ⋯ on a post copies it, takes it off the site or moves it to the Trash.',
      'The big card on home comes first here. Pick one under its ⋯ and it stays until you change it.',
    ],
  },
  '/admin/content/sections': {
    title: 'Sections',
    lines: [
      'What a post can be filed under. Visitors filter News by these.',
      'The arrows set the order in the editor. A new post starts in the first one.',
      'A new name shows on every post in the section. Links to it keep working.',
      'Removing a section never deletes a post: you pick where its posts go.',
    ],
  },
  '/admin/storefront/policies': {
    title: 'Policies',
    lines: [
      'The four policy pages linked at the bottom of every page of the site.',
      'Edit one, then press Publish changes to put it live.',
    ],
  },
  '/admin/shop': {
    title: 'Shop',
    lines: [
      'What customers see: hours, banner, contact details and the Sale link.',
      'The switches change the site at once. Anything typed needs its Save button.',
      'Products, prices and stock are changed in Square.',
    ],
  },
  '/admin/storefront/hours': {
    title: 'Hours and status',
    lines: [
      'Open or closed right now, weekly hours, holidays and short days.',
      'Right now wins, then holidays, then weekly hours. Pickup times follow.',
      'A holiday or “Close for today” can put its own banner up. It comes down by itself.',
      'A change can take a few minutes to reach visitors.',
    ],
  },
  '/admin/activity': {
    title: 'Activity',
    lines: [
      'Who changed what, newest first.',
      'Customer names and emails are never written here.',
    ],
  },
  '/admin/content/news-setup': {
    title: 'News setup',
    lines: [
      'Picks where the news and policies on the site come from.',
      'While it says WordPress, publishing here is not seen by visitors.',
    ],
  },
  '/admin/storefront/banner': {
    title: 'Banner',
    lines: [
      'The strip across the top of the site.',
      'Switching it off keeps the text. It also stops on the end date you set.',
      'Up to 200 characters. A link makes the whole banner tappable.',
    ],
  },
  '/admin/storefront/info': {
    title: 'Shop info',
    lines: [
      'Name, address, phone and email show in the site footer. All are required.',
      'Each social profile saves on its own. Remove can be undone for a few seconds.',
    ],
  },
};

/** Any one post in the editor. */
const EDITOR: Help = {
  title: 'Writing a post',
  lines: [
    'What you type saves by itself; "Saved" shows when it has.',
    'Publish puts it on the site. Until then only Preview shows it.',
    'Add photos, clips, Products and events from the buttons under the text.',
    'Move to Trash can be undone from the Posts list for a while.',
  ],
};

export function helpFor(pathname: string): Help | null {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  if (/^\/admin\/content\/posts\/(?!preview)[^/]+$/.test(path)) return EDITOR;
  return HELP[path] ?? null;
}
