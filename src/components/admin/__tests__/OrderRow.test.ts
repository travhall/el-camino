/**
 * @vitest-environment node
 */
import { describe, it, expect } from 'vitest';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { Window } from 'happy-dom';
import OrderRow from '@/components/admin/OrderRow.astro';
import type { AdminOrder, OrderKind } from '@/lib/admin/orders';

const order: AdminOrder = {
  orderId: 'ORDERSHIPAAAA1111',
  shortId: 'AAAA1111',
  createdAt: 'Nov 20, 2026',
  createdAtIso: '2026-11-20T15:00:00.000Z',
  completedAt: '',
  completedAtIso: '',
  customerName: 'Ada Shipper',
  customerEmail: 'ada.shipper@example.com',
  customerPhone: '',
  address: '1 Test Street, Austin, TX 78701',
  addressLines: [],
  items: [
    { name: 'Test Tee', variation: 'M', qty: '2' },
    { name: 'Custom item', qty: '1' },
  ],
  note: 'Leave on the porch',
  total: '$65.00',
  totalCents: 6500,
  pickupAt: '',
  pickupAtIso: '',
  trackingNumber: '',
  carrier: '',
  type: 'SHIPMENT',
};

async function render(
  kind: OrderKind,
  over: Partial<AdminOrder> = {},
  props: Record<string, unknown> = {}
) {
  const container = await AstroContainer.create();
  const html = await container.renderToString(OrderRow, {
    props: { order: { ...order, ...over }, kind, ...props },
    slots: { actions: '<b id="act">act</b>', foot: '<b id="hide">hide</b>' },
  });
  const window = new Window();
  window.document.body.innerHTML = html;
  return window.document;
}

describe('OrderRow', () => {
  it('starts closed, showing who, what and how old', async () => {
    const document = await render('shipping');
    const row = document.querySelector('details.order-row')!;
    expect(row.hasAttribute('open')).toBe(false);
    const summary = row.querySelector('summary')!.textContent!;
    expect(summary).toContain('Ada Shipper');
    expect(summary).toContain('2× Test Tee — M · Custom item');
    expect(summary).toContain('Nov 20');
  });

  it('carries what the list script searches, sorts and names', async () => {
    const row = (await render('shipping')).querySelector('.order-row')!;
    expect(row.getAttribute('data-customer')).toBe('ada shipper');
    expect(row.getAttribute('data-order-id')).toBe('aaaa1111');
    expect(row.getAttribute('data-items')).toContain('test tee');
    expect(row.getAttribute('data-date')).toBe(order.createdAtIso);
    expect(row.getAttribute('data-short')).toBe('AAAA1111');
    expect(row.getAttribute('data-type')).toBe('SHIPMENT');
  });

  it('prints half a page, or a whole one when the order is long', async () => {
    const lines = (n: number) =>
      Array.from({ length: n }, () => ({ name: 'Wheel', qty: '1' }));
    const size = async (n: number) =>
      (await render('shipping', { items: lines(n) }, { slip: true }))
        .querySelector('.packing-slip')!
        .getAttribute('data-size');

    expect(await size(4)).toBe('half');
    expect(await size(5)).toBe('full');
    expect(
      (await render('shipping')).querySelector('.packing-slip')
    ).toBeNull();
  });

  it('opens into a packing slip with copies and the actions', async () => {
    const document = await render('shipping');
    const slip = document.querySelectorAll('[data-line]');
    expect(slip).toHaveLength(2);
    expect(Array.from(slip[0].children, (c) => c.textContent!.trim())).toEqual([
      '2',
      'Test Tee',
      'M',
    ]);
    expect(document.body.textContent).toContain('Leave on the porch');
    expect(
      document
        .querySelector('[aria-label="Copy address for Ada Shipper"]')!
        .getAttribute('data-copy')
    ).toBe(order.address);
    expect(
      document.querySelector('[aria-label="Copy order ID AAAA1111"]')
    ).not.toBeNull();
    expect(document.getElementById('act')).not.toBeNull();
    expect(document.getElementById('hide')).not.toBeNull();
    expect(document.body.textContent).toContain('$65.00');
  });

  it('says there is no address without offering to copy it', async () => {
    const document = await render('shipping', { address: 'No address' });
    expect(document.body.textContent).toContain('No address');
    expect(document.querySelector('[aria-label^="Copy address"]')).toBeNull();
  });

  it('shows when a pick up is due', async () => {
    const document = await render(
      'pickup',
      {
        type: 'PICKUP',
        address: '',
        addressLines: [],
        pickupAt: 'Mon, Dec 28, 2:00 PM CST',
        pickupAtIso: '2026-12-28T20:00:00.000Z',
      },
      { now: new Date('2026-12-26T18:00:00.000Z') }
    );
    expect(document.querySelector('summary')!.textContent).toContain(
      'Dec 28, 2:00 PM'
    );
    expect(document.body.textContent).toContain(
      'Ready by Mon, Dec 28, 2:00 PM CST'
    );
  });

  it('says how a finished order left, and when', async () => {
    const summary = (
      await render('completed', {
        completedAtIso: '2026-12-20T18:00:00.000Z',
      })
    ).querySelector('summary')!.textContent!;
    expect(summary).toContain('shipped');
    expect(summary).toContain('Dec 20');
  });

  it('gives a finished order its full dates once open', async () => {
    const document = await render('completed', { completedAt: 'Dec 20, 2026' });
    expect(document.body.textContent).toContain('Shipped Dec 20, 2026');
    expect(document.body.textContent).toContain('Ordered Nov 20, 2026');
  });

  it('marks an order whose email did not send', async () => {
    expect((await render('shipping')).body.textContent).not.toContain(
      'Email didn’t send'
    );
    expect(
      (await render('shipping', {}, { emailFailed: true })).querySelector(
        'summary'
      )!.textContent
    ).toContain('Email didn’t send');
  });

  it('arrives closed, and takes the name Today gives it', async () => {
    const row = (
      await render('shipping', {}, { prefix: 'Ship to ', heading: 'h3' })
    ).querySelector('.order-row')!;
    expect(row.hasAttribute('open')).toBe(false);
    expect(row.querySelector('h3')!.textContent).toContain('Ship to');
  });

  it('flags a late order on its closed line', async () => {
    const summary = (
      await render('shipping', { createdAtIso: '2020-01-01T00:00:00Z' })
    ).querySelector('summary')!;
    expect(summary.textContent).toMatch(/Waiting \d+ days/);
  });

  it('can call or text the number on the order', async () => {
    const row = await render('shipping', {
      customerPhone: '+1 (512) 555-0100',
    });
    expect(row.querySelector('a[href="tel:+15125550100"]')).not.toBeNull();
    expect(row.querySelector('a[href="sms:+15125550100"]')).not.toBeNull();
  });

  it('points an unsent email at Today, outside the tappable line', async () => {
    const link = (
      await render('shipping', {}, { emailFailed: true })
    ).querySelector('a[href="/admin"]')!;
    expect(link.textContent).toContain('Send it again on Today');
    expect(link.closest('summary')).toBeNull();
  });
});
