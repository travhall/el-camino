import { describe, it, expect, vi, beforeEach } from 'vitest';

const loadOrderQueue = vi.fn();
const isAdminAuthenticated = vi.fn();
vi.mock('@/lib/admin/today', () => ({ loadOrderQueue }));
vi.mock('@/lib/admin/auth', () => ({ isAdminAuthenticated }));

const { GET } = await import('../order-count');

const call = () =>
  GET({
    request: new Request('http://x/api/admin/order-count'),
    cookies: {},
    redirect: (to: string) =>
      new Response(null, { status: 302, headers: { Location: to } }),
  } as never) as Promise<Response>;

beforeEach(() => {
  loadOrderQueue.mockReset();
  isAdminAuthenticated.mockReset().mockReturnValue(true);
});

describe('GET /api/admin/order-count', () => {
  it('adds what is to ship to what is to be picked up', async () => {
    loadOrderQueue.mockImplementation(async (kind: string) => ({
      count: kind === 'shipping' ? 3 : 2,
      oldestIso: null,
    }));
    const res = await call();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ok: true,
      count: 5,
      shipping: 3,
      pickup: 2,
    });
  });

  it('gives no number rather than a wrong one when a list fails', async () => {
    loadOrderQueue.mockImplementation(async (kind: string) => {
      if (kind === 'pickup') throw new Error('Square is down');
      return { count: 3, oldestIso: null };
    });
    const res = await call();
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ ok: false });
  });

  it('asks nothing of Square without a session', async () => {
    isAdminAuthenticated.mockReturnValue(false);
    const res = await call();
    expect([302, 401]).toContain(res.status);
    expect(loadOrderQueue).not.toHaveBeenCalled();
  });
});
