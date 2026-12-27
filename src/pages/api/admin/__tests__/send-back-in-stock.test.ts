import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/admin/auth', () => ({
  isAdminAuthenticated: vi.fn().mockReturnValue(true),
  parseAdminFormData: vi.fn(async (request: Request) => {
    try {
      return await request.formData();
    } catch {
      return null;
    }
  }),
}));

vi.mock('@/lib/backInStock', () => ({
  getSubscriptionsForVariation: vi.fn(),
  removeSubscription: vi.fn(),
}));

vi.mock('@/lib/square/inventory', () => ({
  checkBulkInventory: vi.fn(),
}));

vi.mock('@/lib/email/sender', () => ({
  sendBackInStockNotification: vi.fn(),
}));

import { POST } from '../send-back-in-stock';
import { isAdminAuthenticated } from '@/lib/admin/auth';
import {
  getSubscriptionsForVariation,
  removeSubscription,
  type BisSubscription,
} from '@/lib/backInStock';
import { sendBackInStockNotification } from '@/lib/email/sender';
import { checkBulkInventory } from '@/lib/square/inventory';

const URL_BASE = 'https://example.com/api/admin/send-back-in-stock';

type Context = Parameters<typeof POST>[0];

function makeContext(fields: Record<string, string>): Context {
  const formData = new FormData();
  for (const [key, value] of Object.entries(fields)) formData.set(key, value);
  const request = new Request(URL_BASE, { method: 'POST', body: formData });
  return {
    request,
    cookies: {},
    redirect: (url: string) =>
      new Response(null, { status: 302, headers: { Location: url } }),
  } as unknown as Context;
}

const subscribers: BisSubscription[] = [
  {
    productId: 'prod-1',
    email: 'a@example.com',
    productTitle: 'Deck',
    productUrl: '/products/deck',
    variationId: 'var-1',
    submittedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    productId: 'prod-1',
    email: 'b@example.com',
    productTitle: 'Deck',
    productUrl: '/products/deck',
    variationId: 'var-1',
    submittedAt: '2026-01-01T00:00:00.000Z',
  },
];

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(isAdminAuthenticated).mockReturnValue(true);
  vi.mocked(checkBulkInventory).mockResolvedValue({ 'var-1': 3 });
});

describe('POST /api/admin/send-back-in-stock', () => {
  it('redirects to login when not authenticated', async () => {
    vi.mocked(isAdminAuthenticated).mockReturnValue(false);
    const res = await POST(
      makeContext({ productId: 'prod-1', variationId: 'var-1' })
    );
    expect(res.status).toBe(302);
    expect(res.headers.get('Location')).toContain('/admin/login');
  });

  it('returns 400 when productId is missing', async () => {
    const res = await POST(makeContext({}));
    expect(res.status).toBe(400);
  });

  it('redirects with error=none when there are no subscribers', async () => {
    vi.mocked(getSubscriptionsForVariation).mockResolvedValue([]);
    const res = await POST(
      makeContext({ productId: 'prod-1', variationId: 'var-1' })
    );
    expect(res.status).toBe(302);
    expect(res.headers.get('Location')).toContain('error=none');
  });

  it('sends emails, removes subscriptions, and redirects with sent count', async () => {
    vi.mocked(getSubscriptionsForVariation).mockResolvedValue(subscribers);
    vi.mocked(sendBackInStockNotification).mockResolvedValue(undefined);
    vi.mocked(removeSubscription).mockResolvedValue(undefined);

    const res = await POST(
      makeContext({ productId: 'prod-1', variationId: 'var-1' })
    );
    expect(sendBackInStockNotification).toHaveBeenCalledTimes(2);
    expect(removeSubscription).toHaveBeenCalledTimes(2);
    expect(res.status).toBe(302);
    expect(res.headers.get('Location')).toContain('sent=2');
  });

  it('counts failed sends separately and includes failed param in redirect', async () => {
    vi.mocked(getSubscriptionsForVariation).mockResolvedValue(subscribers);
    vi.mocked(sendBackInStockNotification)
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('Resend error'));
    vi.mocked(removeSubscription).mockResolvedValue(undefined);

    const res = await POST(
      makeContext({ productId: 'prod-1', variationId: 'var-1' })
    );
    const loc = res.headers.get('Location') ?? '';
    expect(loc).toContain('sent=1');
    expect(loc).toContain('failed=1');
  });

  it('asks only for the people waiting on that size', async () => {
    vi.mocked(getSubscriptionsForVariation).mockResolvedValue(subscribers);
    await POST(makeContext({ productId: 'prod-1', variationId: 'var-1' }));
    expect(getSubscriptionsForVariation).toHaveBeenCalledWith(
      'prod-1',
      'var-1'
    );
  });

  it('sends nothing and keeps the list while that size is sold out', async () => {
    vi.mocked(getSubscriptionsForVariation).mockResolvedValue(subscribers);
    vi.mocked(checkBulkInventory).mockResolvedValue({ 'var-1': 0 });

    const res = await POST(
      makeContext({ productId: 'prod-1', variationId: 'var-1' })
    );

    expect(sendBackInStockNotification).not.toHaveBeenCalled();
    expect(removeSubscription).not.toHaveBeenCalled();
    expect(res.headers.get('Location')).toContain('error=stock');
  });

  it('sends without a stock check when the signup recorded no size', async () => {
    vi.mocked(getSubscriptionsForVariation).mockResolvedValue(subscribers);

    const res = await POST(makeContext({ productId: 'prod-1' }));

    expect(checkBulkInventory).not.toHaveBeenCalled();
    expect(res.headers.get('Location')).toContain('sent=2');
  });
});

describe('sending from Today', () => {
  const fields = { productId: 'prod-1', variationId: 'var-1', from: '/admin' };
  const location = async () =>
    (await POST(makeContext(fields))).headers.get('Location');

  beforeEach(() => {
    vi.mocked(getSubscriptionsForVariation).mockResolvedValue(subscribers);
    vi.mocked(sendBackInStockNotification).mockResolvedValue(
      undefined as never
    );
  });

  it('comes back to Today with what happened', async () => {
    expect(await location()).toBe('/admin?sent=2');
  });

  it('comes back to Today when there is no stock after all', async () => {
    vi.mocked(checkBulkInventory).mockResolvedValue({ 'var-1': 0 });
    expect(await location()).toBe('/admin?error=stock');
  });

  it('comes back to Today when nobody is waiting any more', async () => {
    vi.mocked(getSubscriptionsForVariation).mockResolvedValue([]);
    expect(await location()).toBe('/admin?error=none');
  });

  it('goes to the Waiting list for any other from', async () => {
    const res = await POST(
      makeContext({ ...fields, from: 'https://evil.example' })
    );
    expect(res.headers.get('Location')).toBe(
      '/admin/orders/back-in-stock?sent=2'
    );
  });
});
