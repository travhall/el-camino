/**
 * @vitest-environment node
 */
import { describe, it, expect } from 'vitest';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { Window } from 'happy-dom';
import OrderCard from '@/components/admin/OrderCard.astro';
import type { AdminOrder, OrderKind } from '@/lib/admin/orders';

const order: AdminOrder = {
  orderId: 'ORDERSHIPAAAA1111',
  shortId: 'AAAA1111',
  createdAt: 'Nov 20',
  createdAtIso: '2026-11-20T15:00:00.000Z',
  completedAt: '',
  completedAtIso: '',
  customerName: 'Ada Shipper',
  customerEmail: 'ada.shipper@example.com',
  customerPhone: '',
  address: '1 Test Street, Austin, TX 78701',
  items: [{ name: 'Test Deck', qty: '1' }],
  note: '',
  total: '$65.00',
  totalCents: 6500,
  pickupAt: '',
  trackingNumber: '',
  carrier: '',
  type: 'SHIPMENT',
};

async function render(kind: OrderKind, over: Partial<AdminOrder> = {}) {
  const container = await AstroContainer.create();
  const html = await container.renderToString(OrderCard, {
    props: { order: { ...order, ...over }, kind },
  });
  const window = new Window();
  window.document.body.innerHTML = html;
  return window.document;
}

describe('OrderCard', () => {
  it.each<OrderKind>(['shipping', 'pickup', 'completed'])(
    'links a %s card to that order in Square',
    async (kind) => {
      const link = (await render(kind)).querySelector('a')!;
      expect(link.getAttribute('href')).toMatch(
        /\/dashboard\/orders\/overview\/ORDERSHIPAAAA1111$/
      );
      expect(link.getAttribute('target')).toBe('_blank');
      expect(link.getAttribute('rel')).toBe('noopener');
    }
  );

  it('copies the address', async () => {
    const button = (await render('shipping')).querySelector(
      '[aria-label="Copy address for Ada Shipper"]'
    )!;
    expect(button.getAttribute('data-copy')).toBe(order.address);
  });

  it('says there is no address without offering to copy it', async () => {
    const document = await render('shipping', { address: 'No address' });
    expect(document.body.textContent).toContain('No address');
    expect(document.querySelector('[aria-label^="Copy address"]')).toBeNull();
  });
});
