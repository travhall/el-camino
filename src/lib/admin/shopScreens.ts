/**
 * The rows of the Shop page: each screen under it and what it is set to now.
 * A source that cannot be read says so in its own row and leaves the rest.
 */

import { loadStorefront } from '@/lib/admin/today';
import type { BannerView } from '@/lib/admin/today';
import { adminSections } from '@/lib/admin/navigation';
import { formatMonthDay } from '@/lib/shopStatus';
import { getSocialLinks } from '@/lib/socialLinks';
import { getSalePageVisible } from '@/lib/saleVisibility';
import { getShopPageVisible } from '@/lib/shopVisibility';

export interface ShopRow {
  href: string;
  label: string;
  value: string;
}

const COULD_NOT_LOAD = 'Could not load';

const read = (work: () => Promise<string>) =>
  work().catch(() => COULD_NOT_LOAD);

function bannerValue({ state, text, expiresAt }: BannerView): string {
  if (state === 'live') return `On: “${text}”`;
  if (state === 'expired' && expiresAt) {
    return `Ended ${formatMonthDay(expiresAt.slice(5))}`;
  }
  return 'Off';
}

const shown = (visible: boolean) => (visible ? 'shown' : 'hidden');

export async function loadShopRows(): Promise<ShopRow[]> {
  const storefront = loadStorefront();
  const [hours, banner, info, menu] = await Promise.all([
    storefront.then((s) => (s.ok ? s.value.status.text : COULD_NOT_LOAD)),
    storefront.then((s) =>
      s.ok ? bannerValue(s.value.banner) : COULD_NOT_LOAD
    ),
    read(async () => {
      const count = (await getSocialLinks()).length;
      const profiles = count === 1 ? 'profile' : 'profiles';
      return `Address, phone, email and ${count} social ${profiles}`;
    }),
    read(async () => {
      const [sale, shop] = await Promise.all([
        getSalePageVisible(),
        getShopPageVisible(),
      ]);
      return `Sale ${shown(sale)}, The Shop ${shown(shop)}`;
    }),
  ]);

  const values: Record<string, string> = {
    '/admin/storefront/hours': hours,
    '/admin/storefront/banner': banner,
    '/admin/storefront/info': info,
    '/admin/storefront/navigation': menu,
    '/admin/storefront/policies': 'Privacy, returns, shipping and terms',
    '/admin/help/square': 'Names, photos, prices, stock and sales',
  };
  return adminSections
    .find((s) => s.id === 'storefront')!
    .items.filter((item) => item.hidden)
    .map(({ href, label }) => ({ href, label, value: values[href] }));
}
