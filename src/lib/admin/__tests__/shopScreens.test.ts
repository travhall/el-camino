import { describe, it, expect, vi, beforeEach } from 'vitest';

const loadStorefront = vi.fn();
const getSocialLinks = vi.fn();
const getSalePageVisible = vi.fn();
const getShopPageVisible = vi.fn();

vi.mock('@/lib/admin/today', () => ({ loadStorefront }));
vi.mock('@/lib/socialLinks', () => ({ getSocialLinks }));
vi.mock('@/lib/saleVisibility', () => ({ getSalePageVisible }));
vi.mock('@/lib/shopVisibility', () => ({ getShopPageVisible }));

const { loadShopRows } = await import('../shopScreens');

const storefront = (banner: Record<string, unknown>) => ({
  ok: true,
  value: { status: { text: 'Open now, until 7pm (regular hours)' }, banner },
});

const values = async () =>
  Object.fromEntries((await loadShopRows()).map((r) => [r.label, r.value]));

beforeEach(() => {
  loadStorefront
    .mockReset()
    .mockResolvedValue(
      storefront({ state: 'live', text: 'New decks Friday', expiresAt: null })
    );
  getSocialLinks.mockReset().mockResolvedValue([{}, {}, {}]);
  getSalePageVisible.mockReset().mockResolvedValue(true);
  getShopPageVisible.mockReset().mockResolvedValue(false);
});

describe('loadShopRows', () => {
  it('lists the shop screens with what each is set to', async () => {
    expect(await values()).toEqual({
      'Hours and status': 'Open now, until 7pm (regular hours)',
      'Announcement banner': 'On: “New decks Friday”',
      'Shop info': 'Address, phone, email and 3 social profiles',
      'Site menu': 'Sale shown, The Shop hidden',
      Policies: 'Privacy, returns, shipping and terms',
      'Adding products in Square': 'Names, photos, prices, stock and sales',
    });
  });

  it('says when an ended or switched-off banner is not showing', async () => {
    loadStorefront.mockResolvedValue(
      storefront({ state: 'expired', text: 'x', expiresAt: '2026-04-20' })
    );
    expect((await values())['Announcement banner']).toBe('Ended April 20');

    loadStorefront.mockResolvedValue(
      storefront({ state: 'off', text: 'x', expiresAt: null })
    );
    expect((await values())['Announcement banner']).toBe('Off');
  });

  it('counts one profile as one', async () => {
    getSocialLinks.mockResolvedValue([{}]);
    expect((await values())['Shop info']).toBe(
      'Address, phone, email and 1 social profile'
    );
  });

  it('keeps every row when a source cannot be read', async () => {
    loadStorefront.mockResolvedValue({ ok: false });
    getSalePageVisible.mockRejectedValue(new Error('Blobs down'));
    const found = await values();
    expect(found['Hours and status']).toBe('Could not load');
    expect(found['Announcement banner']).toBe('Could not load');
    expect(found['Site menu']).toBe('Could not load');
    expect(found['Shop info']).toContain('social profiles');
  });
});
