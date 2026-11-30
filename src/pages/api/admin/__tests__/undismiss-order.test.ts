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

vi.mock('@/lib/admin/dismissedOrders', () => ({
  undismissOrder: vi.fn(),
}));

import { POST } from '../undismiss-order';
import { isAdminAuthenticated } from '@/lib/admin/auth';
import { undismissOrder } from '@/lib/admin/dismissedOrders';

const URL_BASE = 'https://example.com/api/admin/undismiss-order';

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

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(isAdminAuthenticated).mockReturnValue(true);
});

describe('POST /api/admin/undismiss-order', () => {
  it('redirects to login when not authenticated, and restores nothing', async () => {
    vi.mocked(isAdminAuthenticated).mockReturnValue(false);
    const res = await POST(makeContext({ orderId: 'order-1' }));
    expect(res.status).toBe(302);
    expect(res.headers.get('Location')).toContain('/admin/login');
    expect(undismissOrder).not.toHaveBeenCalled();
  });

  it('returns 400 when orderId is missing', async () => {
    const res = await POST(makeContext({}));
    expect(res.status).toBe(400);
    expect(undismissOrder).not.toHaveBeenCalled();
  });

  it('restores the order and goes back to the archive with restored=1', async () => {
    vi.mocked(undismissOrder).mockResolvedValue(undefined);
    const res = await POST(
      makeContext({ orderId: 'order-1', from: '/admin/orders/archive' })
    );
    expect(undismissOrder).toHaveBeenCalledWith('order-1');
    expect(res.status).toBe(302);
    expect(res.headers.get('Location')).toBe(
      '/admin/orders/archive?restored=1'
    );
  });

  it('defaults to the archive, where the hidden list is', async () => {
    vi.mocked(undismissOrder).mockResolvedValue(undefined);
    const res = await POST(
      makeContext({ orderId: 'order-1', from: 'https://evil.com' })
    );
    expect(res.headers.get('Location')).toBe(
      '/admin/orders/archive?restored=1'
    );
  });

  it('redirects with an error when the restore fails', async () => {
    vi.mocked(undismissOrder).mockRejectedValue(new Error('blobs down'));
    const res = await POST(makeContext({ orderId: 'order-1' }));
    expect(res.status).toBe(302);
    expect(res.headers.get('Location')).toBe(
      '/admin/orders/archive?error=restore'
    );
  });
});
