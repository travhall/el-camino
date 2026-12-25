// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { APIContext } from 'astro';

const signedIn = vi.fn();
const readCatalog = vi.fn();
const soldOutIds = vi.fn();
const stockCounts = vi.fn();
const recordActivity = vi.fn();

vi.mock('@/lib/admin/auth', () => ({
  isAdminAuthenticated: () => signedIn(),
  parseAdminFormData: vi.fn(),
}));
vi.mock('@/lib/admin/activityLog', () => ({ recordActivity }));
vi.mock('@/lib/posts/store', () => ({
  getPost: vi.fn(),
  rebuildIndex: vi.fn(),
}));
vi.mock('@/lib/posts/catalog', () => ({
  readCatalog: () => readCatalog(),
  soldOutIds: (products: unknown) => soldOutIds(products),
  stockCounts: (products: unknown) => stockCounts(products),
}));

const { GET } = await import('../product-search');

const call = (q: string) => ask(`q=${q}`);
const ask = (query: string) => {
  const url = new URL(`http://shop.test/api/admin/product-search?${query}`);
  return GET({
    request: new Request(url, { headers: { Accept: 'application/json' } }),
    cookies: {},
    redirect: () => new Response(null, { status: 302 }),
    url,
  } as unknown as APIContext);
};

const TEE = { id: 'T', title: 'Test Tee', price: 25, image: 'i' };
const DECK = { id: 'D', title: 'Test Deck', price: 60, image: 'j' };

beforeEach(() => {
  vi.clearAllMocks();
  signedIn.mockReturnValue(true);
  readCatalog.mockResolvedValue([TEE, DECK]);
  soldOutIds.mockResolvedValue(new Set(['T']));
  stockCounts.mockResolvedValue(new Map([['D', 4]]));
});

describe('GET /api/admin/product-search', () => {
  it('is for the admin only', async () => {
    signedIn.mockReturnValue(false);

    const response = await call('tee');

    expect(response.status).toBe(401);
    expect(readCatalog).not.toHaveBeenCalled();
  });

  it('answers with the matches and whether each is sold out', async () => {
    const response = await call('test');

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ok: true,
      products: [
        {
          id: 'T',
          name: 'Test Tee',
          price: 25,
          image: 'i',
          soldOut: true,
        },
        {
          id: 'D',
          name: 'Test Deck',
          price: 60,
          image: 'j',
          soldOut: false,
        },
      ],
    });
    expect(recordActivity).not.toHaveBeenCalled();
  });

  it('describes the picked Products, with how many there are', async () => {
    const response = await ask('ids=D,GONE,T');

    expect(await response.json()).toEqual({
      ok: true,
      products: [
        { id: 'D', name: 'Test Deck', price: 60, image: 'j', stock: 4 },
        { id: 'T', name: 'Test Tee', price: 25, image: 'i', stock: null },
      ],
    });
    expect(stockCounts).toHaveBeenCalledWith([DECK, TEE]);
  });

  it('asks about the stock of the matches only', async () => {
    await call('deck');
    expect(soldOutIds).toHaveBeenCalledWith([DECK]);
  });

  it('says the Products could not be loaded, not that none match', async () => {
    readCatalog.mockResolvedValue([]);

    const response = await call('tee');

    expect(response.status).toBe(503);
    expect((await response.json()).message).toContain('could not be loaded');
  });
});
