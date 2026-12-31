/**
 * What the Shop page shows. Each source loads on its own and never rejects, so
 * one that cannot be read says so in its own block and leaves the rest.
 */
import { loadStorefront, settle } from '@/lib/admin/today';
import { getAnnouncementBanner } from '@/lib/announcementBanner';
import { getContactInfo } from '@/lib/contactInfo';
import { formatTime, getShopHoursRaw } from '@/lib/shopHours';
import type { ShopHoursEntry } from '@/lib/shopHours';
import { getSocialLinks } from '@/lib/socialLinks';

/** One line a day, as the page lists them. */
export function weekRows(hours: ShopHoursEntry[]) {
  return hours.map(({ day, isOpen, open, close }) => ({
    day,
    hours:
      isOpen && open && close
        ? `${formatTime(open)} to ${formatTime(close)}`
        : 'Closed',
  }));
}

export async function loadShopScreen() {
  const [storefront, week, banner, contact, socials] = await Promise.all([
    loadStorefront(),
    settle(async () => weekRows(await getShopHoursRaw())),
    // Read whole: saving the form on this page writes every field of it
    settle(getAnnouncementBanner),
    settle(getContactInfo),
    settle(async () => (await getSocialLinks()).length),
  ]);
  return { storefront, week, banner, contact, socials };
}
