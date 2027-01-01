/**
 * @vitest-environment node
 */
import { describe, it, expect } from 'vitest';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { Window } from 'happy-dom';
import OrderEntry from '@/components/admin/OrderEntry.astro';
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
  items: [{ name: 'Test Deck', qty: '1' }],
  note: '',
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
  readySentAt?: string,
  remindedAt?: string
) {
  const container = await AstroContainer.create();
  const html = await container.renderToString(OrderEntry, {
    props: { order: { ...order, ...over }, kind, readySentAt, remindedAt },
  });
  const window = new Window();
  window.document.body.innerHTML = html;
  return window.document;
}

const form = (document: Awaited<ReturnType<typeof render>>, action: string) =>
  document.querySelector(`form[action="/api/admin/${action}"]`);

describe('OrderEntry', () => {
  it('asks before marking shipped, and warns without tracking', async () => {
    const document = await render('shipping');
    const ship = form(document, 'mark-shipped')!;
    expect(ship.getAttribute('data-order-action')).toBe('shipped');
    expect(ship.getAttribute('data-confirm')).toContain(
      'email the customer a shipping confirmation'
    );
    expect(ship.getAttribute('data-confirm-warn-if-empty')).toBe(
      'trackingNumber'
    );
    const hide = form(document, 'dismiss-order')!;
    // Hide asks nothing: the toast offers Undo
    expect(hide.hasAttribute('data-confirm')).toBe(false);
    expect(
      hide.querySelector('input[name="from"]')!.getAttribute('value')
    ).toBe('/admin/orders/shipping');
  });

  it('keeps the ready-email mark out of sight until one has been sent', async () => {
    const document = await render('pickup', { type: 'PICKUP', address: '' });

    for (const mark of ['[data-ready-tag]', '[data-ready-sent]']) {
      expect(document.querySelector(mark)!.hasAttribute('hidden')).toBe(true);
    }
  });

  it('shows when they were told, and offers a reminder instead', async () => {
    const document = await render(
      'pickup',
      { type: 'PICKUP', address: '' },
      '2020-12-26T21:05:00.000Z'
    );
    const tag = document.querySelector('summary [data-ready-tag]')!;
    const when = document.querySelector('[data-ready-sent]')!;
    const send = document.querySelector('[data-order-reminder]')!;

    expect(tag.hasAttribute('hidden')).toBe(false);
    expect(tag.textContent!.trim()).toBe('Told Dec 26');
    expect(when.textContent).toContain('Sat, Dec 26, 3:05 PM');
    expect(send.textContent!.trim()).toBe('Send reminder');
    expect(send.getAttribute('data-kind')).toBe('reminder');
    expect(send.getAttribute('data-sent-on')).toContain('Sat, Dec 26, 3:05 PM');
    expect(send.getAttribute('data-confirm-action')).toBe('Send reminder');
    expect(send.getAttribute('data-confirm')).toContain(
      'The ready email went on Sat, Dec 26, 3:05 PM'
    );
  });

  it('shows the latest reminder', async () => {
    const document = await render(
      'pickup',
      { type: 'PICKUP', address: '' },
      '2020-12-26T21:05:00.000Z',
      '2020-12-28T16:00:00.000Z'
    );

    expect(
      document.querySelector('summary [data-ready-tag]')!.textContent!.trim()
    ).toBe('Reminded Dec 28');
    expect(
      document
        .querySelector('[data-order-reminder]')!
        .getAttribute('data-confirm')
    ).toContain('The last reminder went on Mon, Dec 28, 10:00 AM');
  });

  it('offers picked up, the ready email and hide for a pick up', async () => {
    const document = await render('pickup', { type: 'PICKUP', address: '' });
    expect(
      form(document, 'mark-pickedup')!.getAttribute('data-confirm')
    ).toContain('No email is sent');
    expect(
      document
        .querySelector('[data-order-reminder]')!
        .getAttribute('data-order-id')
    ).toBe(order.orderId);
    const send = document.querySelector('[data-order-reminder]')!;
    expect(send.textContent!.trim()).toBe('Send ready email');
    expect(send.getAttribute('data-confirm')).toContain('is ready for pickup?');
    expect(send.getAttribute('data-confirm')).not.toContain('reminder');
    expect(
      form(document, 'dismiss-order')!
        .querySelector('input[name="from"]')!
        .getAttribute('value')
    ).toBe('/admin/orders/pickups');
  });

  it('edits tracking on a finished shipment, with no hide', async () => {
    const document = await render('completed', {
      trackingNumber: '9400',
      carrier: 'DHL Express',
    });
    const edit = form(document, 'mark-shipped')!;
    expect(edit.getAttribute('data-order-action')).toBeNull();
    expect(
      edit.querySelector('input[name="trackingNumber"]')!.getAttribute('value')
    ).toBe('9400');
    // A carrier that is not in the list is kept, not silently changed.
    expect(edit.querySelector('option[selected]')!.textContent!.trim()).toBe(
      'DHL Express'
    );
    expect(form(document, 'dismiss-order')).toBeNull();
  });

  it('emails corrected tracking only from the button that says so', async () => {
    const document = await render('completed', { trackingNumber: '9400' });
    const edit = form(document, 'mark-shipped')!;
    expect(edit.hasAttribute('data-confirm')).toBe(false);
    const send = edit.querySelector('button[name="notify"]')!;
    expect(send.getAttribute('data-confirm')).toContain(
      'second shipping email'
    );
  });

  it('has no action for a finished pick up', async () => {
    const document = await render('completed', { type: 'PICKUP' });
    expect(document.querySelector('form')).toBeNull();
  });
});
