/**
 * The order actions answer JSON when the caller asks for it (plan 246), which
 * is how the order list runs them in place. The redirect behavior for a plain
 * form post is asserted in each route's own test file and is not repeated here.
 */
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

vi.mock('@/lib/square/client', () => ({
  squareClient: { orders: { get: vi.fn(), update: vi.fn() } },
}));

vi.mock('@/lib/email/sender', () => ({ sendShippingConfirmation: vi.fn() }));
vi.mock('@/lib/email/failedEmails', () => ({
  storeFailedEmail: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/lib/admin/dismissedOrders', () => ({ dismissOrder: vi.fn() }));

import { POST as markShipped } from '../mark-shipped';
import { POST as markPickedUp } from '../mark-pickedup';
import { POST as dismiss } from '../dismiss-order';
import { isAdminAuthenticated } from '@/lib/admin/auth';
import { squareClient } from '@/lib/square/client';
import { sendShippingConfirmation } from '@/lib/email/sender';
import { dismissOrder } from '@/lib/admin/dismissedOrders';

type Context = Parameters<typeof markShipped>[0];
type Anything = Awaited<ReturnType<typeof squareClient.orders.get>>;

function ctx(fields: Record<string, string>, accept = 'application/json') {
  const formData = new FormData();
  for (const [k, v] of Object.entries(fields)) formData.set(k, v);
  const request = new Request('https://example.com/api/admin/x', {
    method: 'POST',
    body: formData,
    headers: { Accept: accept },
  });
  return {
    request,
    cookies: {},
    redirect: (url: string) =>
      new Response(null, { status: 302, headers: { Location: url } }),
  } as unknown as Context;
}

const shipment = (state: string) => ({
  order: {
    locationId: 'LOC1',
    version: 3,
    fulfillments: [
      {
        uid: 'f1',
        type: 'SHIPMENT',
        state,
        shipmentDetails: {
          recipient: { emailAddress: 'a@example.com', displayName: 'Ada' },
        },
      },
    ],
  },
});

const pickup = (state: string) => ({
  order: {
    locationId: 'LOC1',
    version: 3,
    fulfillments: [{ uid: 'p1', type: 'PICKUP', state }],
  },
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(isAdminAuthenticated).mockReturnValue(true);
  vi.mocked(squareClient.orders.update).mockResolvedValue({} as Anything);
});

describe('mark-shipped as JSON', () => {
  it('answers ok with emailSent for a shipped order', async () => {
    vi.mocked(squareClient.orders.get).mockResolvedValue(
      shipment('PROPOSED') as unknown as Anything
    );
    vi.mocked(sendShippingConfirmation).mockResolvedValue(undefined);
    const res = await markShipped(ctx({ orderId: 'o1', trackingNumber: 'T1' }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ok: true,
      orderId: 'o1',
      emailSent: true,
    });
  });

  it('is still a success, with a warning, when only the email failed', async () => {
    vi.mocked(squareClient.orders.get).mockResolvedValue(
      shipment('PROPOSED') as unknown as Anything
    );
    vi.mocked(sendShippingConfirmation).mockRejectedValue(new Error('resend'));
    const res = await markShipped(ctx({ orderId: 'o1' }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.emailSent).toBe(false);
    expect(body.error).toBe('email');
    expect(body.message).toMatch(/Today/);
    expect(body.message).not.toMatch(/resend/i);
  });

  it('says what Square rejected, as an error status', async () => {
    vi.mocked(squareClient.orders.get).mockResolvedValue(
      shipment('PROPOSED') as unknown as Anything
    );
    vi.mocked(squareClient.orders.update).mockRejectedValue(
      Object.assign(new Error('x'), {
        errors: [{ detail: 'Version mismatch' }],
      })
    );
    const res = await markShipped(ctx({ orderId: 'o1' }));
    expect(res.status).toBe(502);
    const body = await res.json();
    expect(body).toMatchObject({ ok: false, error: 'update' });
    expect(body.message).toMatch(/nothing changed/);
    expect(body.message).not.toContain('Version mismatch');
  });

  it('reports a missing customer email and an unreadable order', async () => {
    vi.mocked(squareClient.orders.get).mockResolvedValue({
      order: {
        ...shipment('PROPOSED').order,
        fulfillments: [{ uid: 'f1', type: 'SHIPMENT', state: 'PROPOSED' }],
      },
    } as unknown as Anything);
    const noEmail = await markShipped(ctx({ orderId: 'o1' }));
    expect(noEmail.status).toBe(422);
    expect((await noEmail.json()).error).toBe('no-email');

    vi.mocked(squareClient.orders.get).mockRejectedValue(new Error('gone'));
    const gone = await markShipped(ctx({ orderId: 'o1' }));
    expect(gone.status).toBe(502);
    expect((await gone.json()).error).toBe('fetch');
  });

  it('gives a signed-out caller a 401, not a login redirect', async () => {
    vi.mocked(isAdminAuthenticated).mockReturnValue(false);
    const res = await markShipped(ctx({ orderId: 'o1' }));
    expect(res.status).toBe(401);
    expect((await res.json()).error).toBe('unauthorized');
  });

  it('still redirects when the caller did not ask for JSON', async () => {
    vi.mocked(squareClient.orders.get).mockResolvedValue(
      shipment('PROPOSED') as unknown as Anything
    );
    vi.mocked(sendShippingConfirmation).mockResolvedValue(undefined);
    const res = await markShipped(ctx({ orderId: 'o1' }, 'text/html'));
    expect(res.status).toBe(302);
    expect(res.headers.get('Location')).toContain('shipped=1');
  });
});

describe('mark-pickedup as JSON', () => {
  it('answers ok', async () => {
    vi.mocked(squareClient.orders.get).mockResolvedValue(
      pickup('PROPOSED') as unknown as Anything
    );
    const res = await markPickedUp(ctx({ orderId: 'o2' }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, orderId: 'o2' });
  });

  it('says what Square rejected', async () => {
    vi.mocked(squareClient.orders.get).mockResolvedValue(
      pickup('PROPOSED') as unknown as Anything
    );
    vi.mocked(squareClient.orders.update).mockRejectedValue(
      Object.assign(new Error('x'), { errors: [{ detail: 'Nope' }] })
    );
    const res = await markPickedUp(ctx({ orderId: 'o2' }));
    expect(res.status).toBe(502);
    const { message } = await res.json();
    expect(message).toMatch(/nothing changed/);
    expect(message).not.toContain('Nope');
  });

  it('gives a signed-out caller a 401', async () => {
    vi.mocked(isAdminAuthenticated).mockReturnValue(false);
    const res = await markPickedUp(ctx({ orderId: 'o2' }));
    expect(res.status).toBe(401);
  });
});

describe('dismiss-order as JSON', () => {
  it('answers ok', async () => {
    vi.mocked(dismissOrder).mockResolvedValue(undefined);
    const res = await dismiss(
      ctx({
        orderId: 'o3',
        customerName: 'Ada',
        from: '/admin/orders/shipping',
      })
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, orderId: 'o3' });
  });

  it('answers an error status when hiding fails, so the card stays', async () => {
    vi.mocked(dismissOrder).mockRejectedValue(new Error('blobs down'));
    const res = await dismiss(ctx({ orderId: 'o3' }));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.ok).toBe(false);
    expect(body.message).toMatch(/could not be hidden/);
  });
});
