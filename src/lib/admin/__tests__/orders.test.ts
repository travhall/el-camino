import { describe, it, expect } from 'vitest';
import type { Order } from 'square-legacy';
import {
  formatMoney,
  toTotalCents,
  shortId,
  formatDate,
  formatPickupAt,
  parseNote,
  itemsOf,
  isPaid,
  toAdminOrder,
  orderSummary,
  lateLabel,
  searchOrders,
  ageLabel,
  readyLabel,
  toldLabel,
} from '../orders';

describe('toldLabel', () => {
  it('says nothing before an email has gone', () => {
    expect(toldLabel(undefined, undefined)).toBe('');
  });

  it('gives the date the ready email went, in shop time', () => {
    expect(toldLabel('2026-12-26T21:05:00.000Z', undefined)).toBe(
      'Told Dec 26'
    );
    expect(toldLabel('2026-12-27T03:00:00.000Z', undefined)).toBe(
      'Told Dec 26'
    );
  });

  it('shows the reminder over the ready email', () => {
    expect(
      toldLabel('2026-12-14T21:05:00.000Z', '2026-12-27T21:05:00.000Z')
    ).toBe('Reminded Dec 27');
  });
});

const asOrder = (o: unknown) => o as Order;

const shipmentOrder = (over: Record<string, unknown> = {}) =>
  asOrder({
    id: 'ORDERABCDEFGH12345678',
    createdAt: '2026-11-20T15:00:00.000Z',
    totalMoney: { amount: 12500n, currency: 'USD' },
    tenders: [{ id: 't' }],
    lineItems: [
      { name: 'Test Tee', quantity: '2', catalogObjectId: 'V1' },
      { name: 'Test Deck', quantity: '1', catalogObjectId: 'V2' },
    ],
    fulfillments: [
      {
        type: 'SHIPMENT',
        state: 'PROPOSED',
        shipmentDetails: {
          carrier: 'USPS',
          trackingNumber: '9400',
          shippingNote: 'Delivery Instructions: Leave on the porch',
          recipient: {
            displayName: 'Ada Shipper',
            emailAddress: 'ada@example.com',
            address: {
              addressLine1: '1 Test Street',
              locality: 'Austin',
              administrativeDistrictLevel1: 'TX',
              postalCode: '78701',
            },
          },
        },
      },
    ],
    ...over,
  });

const pickupOrder = (over: Record<string, unknown> = {}) =>
  asOrder({
    id: 'ORDERPICKZZZZ99998888',
    createdAt: '2026-11-21T16:00:00.000Z',
    totalMoney: { amount: 4500, currency: 'USD' },
    tenders: [{ id: 't' }],
    lineItems: [{ name: 'Test Wheels', quantity: '1', catalogObjectId: 'V3' }],
    fulfillments: [
      {
        type: 'PICKUP',
        state: 'PROPOSED',
        pickupDetails: {
          note: 'Customer Notes: Coming after work',
          pickupAt: '2026-11-22T23:00:00.000Z',
          recipient: {
            displayName: 'Pat Pickup',
            emailAddress: 'pat@example.com',
            phoneNumber: '+15125550100',
          },
        },
      },
    ],
    ...over,
  });

describe('money, ids and dates', () => {
  it('formats cents from a number or a bigint', () => {
    expect(formatMoney(12500n)).toBe('$125.00');
    expect(formatMoney(4500)).toBe('$45.00');
    expect(formatMoney(5)).toBe('$0.05');
    expect(formatMoney(undefined)).toBe('$0.00');
    expect(formatMoney(null)).toBe('$0.00');
  });

  it('turns a bigint total into a plain number', () => {
    expect(toTotalCents(12500n)).toBe(12500);
    expect(typeof toTotalCents(12500n)).toBe('number');
    expect(toTotalCents(undefined)).toBe(0);
  });

  it('shows the last 8 characters, upper case', () => {
    expect(shortId('orderabcdefgh12345678')).toBe('12345678');
    expect(shortId('abc')).toBe('ABC');
    expect(shortId('')).toBe('');
  });

  it('formats a date, and a dash when there is none', () => {
    expect(formatDate('2026-11-20T15:00:00.000Z')).toBe('Nov 20, 2026');
    expect(formatDate(undefined)).toBe('—');
  });

  it('names the day in store time, not the server zone', () => {
    // 02:30 UTC on Nov 21 is still the evening of Nov 20 in Chicago
    expect(formatDate('2026-11-21T02:30:00.000Z')).toBe('Nov 20, 2026');
  });

  it('formats the pickup time in store time, not the server zone', () => {
    // 23:00 UTC on Nov 22 is 5:00 PM Central (CST, UTC-6)
    expect(formatPickupAt('2026-11-22T23:00:00.000Z')).toBe(
      'Sun, Nov 22, 5:00 PM CST'
    );
    // 04:00 UTC on Jul 4 is 11:00 PM the evening before, Central daylight time
    expect(formatPickupAt('2026-07-04T04:00:00.000Z')).toBe(
      'Fri, Jul 3, 11:00 PM CDT'
    );
    expect(formatPickupAt(undefined)).toBe('');
  });
});

describe('parseNote', () => {
  it('reads delivery instructions for a shipment', () => {
    expect(
      parseNote('Delivery Instructions: Leave on the porch', 'shipping')
    ).toBe('Leave on the porch');
  });

  it('reads customer notes for a pick up, wherever the prefix sits', () => {
    expect(parseNote('Customer Notes: After work', 'pickup')).toBe(
      'After work'
    );
    expect(parseNote('Pickup at 5. Customer Notes: After work', 'pickup')).toBe(
      'After work'
    );
  });

  it('keeps a multi-line note whole', () => {
    expect(
      parseNote('Delivery Instructions: Ring twice\nthen wait', 'shipping')
    ).toBe('Ring twice\nthen wait');
  });

  it('shows nothing for a note without the prefix, an empty one, or none', () => {
    expect(parseNote('Some other note', 'shipping')).toBe('');
    expect(parseNote('Some other note', 'pickup')).toBe('');
    expect(parseNote('Delivery Instructions:', 'shipping')).toBe('');
    expect(parseNote(undefined, 'shipping')).toBe('');
    expect(parseNote('', 'pickup')).toBe('');
  });

  it('does not read the wrong prefix for the list', () => {
    expect(parseNote('Customer Notes: hi', 'shipping')).toBe('');
    expect(parseNote('Delivery Instructions: hi', 'pickup')).toBe('');
  });
});

describe('line items', () => {
  it('keeps items with no catalog id and names an unnamed one', () => {
    const order = asOrder({
      lineItems: [
        { name: 'Test Tee', quantity: '1', catalogObjectId: 'V1' },
        { name: 'Board repair', quantity: '1' },
        { quantity: '3' },
        { name: '   ', quantity: '1' },
      ],
    });
    expect(itemsOf(order)).toEqual([
      { name: 'Test Tee', qty: '1', variationId: 'V1' },
      { name: 'Board repair', qty: '1' },
      { name: 'Custom item', qty: '3' },
      { name: 'Custom item', qty: '1' },
    ]);
  });

  it('leaves out the delivery charge checkout adds as a line', () => {
    const order = asOrder({
      lineItems: [
        { name: 'Test Deck', quantity: '1', catalogObjectId: 'V2' },
        { name: 'Shipping', quantity: '1' },
        { name: 'Shipping label reprint', quantity: '1' },
        { name: 'Shipping', quantity: '1', catalogObjectId: 'V9' },
      ],
    });
    expect(itemsOf(order).map((i) => i.name)).toEqual([
      'Test Deck',
      'Shipping label reprint',
      'Shipping',
    ]);
  });

  it('defaults a missing quantity to 1 and handles no items', () => {
    expect(itemsOf(asOrder({ lineItems: [{ name: 'X' }] }))).toEqual([
      { name: 'X', qty: '1' },
    ]);
    expect(itemsOf(asOrder({}))).toEqual([]);
  });
});

describe('line item variations', () => {
  it('keeps the variation Square returns beside the name', () => {
    const order = asOrder({
      lineItems: [
        { name: 'Test Tee', variationName: 'Black, M', quantity: '1' },
        { name: 'Test Deck', variationName: ' 8.25 ', quantity: '1' },
      ],
    });
    expect(itemsOf(order)).toEqual([
      { name: 'Test Tee', variation: 'Black, M', qty: '1' },
      { name: 'Test Deck', variation: '8.25', qty: '1' },
    ]);
  });

  it('leaves out an empty variation and the "Regular" placeholder', () => {
    const order = asOrder({
      lineItems: [
        { name: 'A', variationName: 'Regular', quantity: '1' },
        { name: 'B', variationName: 'regular ', quantity: '1' },
        { name: 'C', variationName: '   ', quantity: '1' },
        { name: 'D', variationName: null, quantity: '1' },
      ],
    });
    expect(itemsOf(order).map((i) => i.variation)).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
  });
});

describe('isPaid', () => {
  it('needs at least one tender', () => {
    expect(isPaid(asOrder({ tenders: [{ id: 't' }] }))).toBe(true);
    expect(isPaid(asOrder({ tenders: [] }))).toBe(false);
    expect(isPaid(asOrder({}))).toBe(false);
  });
});

describe('address lines', () => {
  it('gives one line each for paper, without the stray spaces', () => {
    const order = shipmentOrder();
    const recipient = order.fulfillments![0].shipmentDetails!.recipient!;
    recipient.address = {
      addressLine1: '9 Pine Road ',
      addressLine2: 'Unit 2',
      locality: 'Waterford ',
      administrativeDistrictLevel1: 'WI',
      postalCode: '53185',
    };
    const mapped = toAdminOrder(order, 'shipping')!;
    expect(mapped.addressLines).toEqual([
      '9 Pine Road',
      'Unit 2',
      'Waterford, WI 53185',
    ]);
    expect(mapped.address).toBe('9 Pine Road, Unit 2, Waterford, WI 53185');
  });
});

describe('toAdminOrder', () => {
  it('maps a shipment', () => {
    expect(toAdminOrder(shipmentOrder(), 'shipping')).toEqual({
      orderId: 'ORDERABCDEFGH12345678',
      shortId: '12345678',
      createdAt: 'Nov 20, 2026',
      createdAtIso: '2026-11-20T15:00:00.000Z',
      completedAt: '',
      completedAtIso: '',
      customerName: 'Ada Shipper',
      customerEmail: 'ada@example.com',
      customerPhone: '',
      address: '1 Test Street, Austin, TX 78701',
      addressLines: ['1 Test Street', 'Austin, TX 78701'],
      items: [
        expect.objectContaining({ name: 'Test Tee', qty: '2' }),
        expect.objectContaining({ name: 'Test Deck', qty: '1' }),
      ],
      note: 'Leave on the porch',
      total: '$125.00',
      totalCents: 12500,
      pickupAt: '',
      pickupAtIso: '',
      trackingNumber: '9400',
      carrier: 'USPS',
      type: 'SHIPMENT',
    });
  });

  it('maps a pick up, with phone, note and ready-by time', () => {
    const order = toAdminOrder(pickupOrder(), 'pickup')!;
    expect(order).toMatchObject({
      customerName: 'Pat Pickup',
      customerEmail: 'pat@example.com',
      customerPhone: '+15125550100',
      note: 'Coming after work',
      pickupAt: 'Sun, Nov 22, 5:00 PM CST',
      address: '',
      addressLines: [],
      type: 'PICKUP',
      total: '$45.00',
    });
  });

  it('maps either kind for the completed list, with tracking on shipments', () => {
    expect(toAdminOrder(shipmentOrder(), 'completed')).toMatchObject({
      type: 'SHIPMENT',
      trackingNumber: '9400',
      carrier: 'USPS',
    });
    expect(toAdminOrder(pickupOrder(), 'completed')).toMatchObject({
      type: 'PICKUP',
      trackingNumber: '',
    });
  });

  it('gives the shipped date for a shipment and the picked-up date for a pick up', () => {
    const shipped = shipmentOrder({
      fulfillments: [
        {
          type: 'SHIPMENT',
          state: 'COMPLETED',
          shipmentDetails: { shippedAt: '2026-11-29T16:00:00.000Z' },
        },
      ],
    });
    expect(toAdminOrder(shipped, 'completed')).toMatchObject({
      createdAt: 'Nov 20, 2026',
      completedAt: 'Nov 29, 2026',
      completedAtIso: '2026-11-29T16:00:00.000Z',
    });

    const pickedUp = pickupOrder({
      fulfillments: [
        {
          type: 'PICKUP',
          state: 'COMPLETED',
          pickupDetails: { pickedUpAt: '2026-11-23T20:30:00.000Z' },
        },
      ],
    });
    expect(toAdminOrder(pickedUp, 'completed')).toMatchObject({
      completedAt: 'Nov 23, 2026',
    });
  });

  it('leaves the completed date empty when Square recorded none', () => {
    expect(toAdminOrder(shipmentOrder(), 'completed')).toMatchObject({
      completedAt: '',
      completedAtIso: '',
    });
    expect(toAdminOrder(pickupOrder(), 'completed')).toMatchObject({
      completedAt: '',
    });
  });

  it("skips an order with no fulfillment of the list's type", () => {
    expect(toAdminOrder(pickupOrder(), 'shipping')).toBeNull();
    expect(toAdminOrder(shipmentOrder(), 'pickup')).toBeNull();
    expect(toAdminOrder(asOrder({ id: 'x' }), 'completed')).toBeNull();
  });

  it('copes with a missing recipient and address', () => {
    const order = toAdminOrder(
      shipmentOrder({
        fulfillments: [{ type: 'SHIPMENT', shipmentDetails: {} }],
      }),
      'shipping'
    )!;
    expect(order.customerName).toBe('Unknown');
    expect(order.customerEmail).toBe('');
    expect(order.address).toBe('No address');
    expect(order.note).toBe('');
  });

  it('keeps a custom line item that the old lists dropped', () => {
    const order = toAdminOrder(
      shipmentOrder({
        lineItems: [{ name: 'Gift wrap', quantity: '1' }, { quantity: '1' }],
      }),
      'shipping'
    )!;
    expect(order.items.map((i) => i.name)).toEqual([
      'Gift wrap',
      'Custom item',
    ]);
  });

  it('handles a bigint total without leaking a bigint into the result', () => {
    const order = toAdminOrder(shipmentOrder(), 'shipping')!;
    expect(typeof order.totalCents).toBe('number');
    expect(() => JSON.stringify(order)).not.toThrow();
  });
});

const listed = (over: Record<string, unknown>) =>
  ({
    shortId: 'AAAA1111',
    customerName: 'Ada Shipper',
    customerEmail: '',
    customerPhone: '',
    items: [{ name: 'Test Deck', variation: '8.25', qty: '1' }],
    ...over,
  }) as unknown as import('@/lib/admin/orders').AdminOrder;

describe('orderSummary', () => {
  it('counts only above one, and keeps custom items', () => {
    expect(
      orderSummary(
        listed({
          items: [
            { name: 'Test Tee', variation: 'M', qty: '2' },
            { name: 'Custom item', qty: '1' },
          ],
        })
      )
    ).toBe('2× Test Tee — M · Custom item');
  });

  it('says when there is nothing on the order', () => {
    expect(orderSummary(listed({ items: [] }))).toBe('No items');
  });
});

describe('searchOrders', () => {
  const ada = listed({});
  const sam = listed({
    shortId: 'EEEE5555',
    customerName: 'Sam Sample',
    items: [{ name: 'Test Wheels', variation: '54mm', qty: '1' }],
  });
  const groups = [
    { label: 'To ship', orders: [ada, sam] },
    { label: 'Done', orders: [sam] },
  ];
  const found = (q: string) =>
    searchOrders(groups, q).map((g) => [
      g.label,
      g.orders.map((o) => o.customerName),
    ]);

  it('matches name, order number and item, ignoring case', () => {
    expect(found('ADA')).toEqual([['To ship', ['Ada Shipper']]]);
    expect(found('#eeee5555')).toEqual([
      ['To ship', ['Sam Sample']],
      ['Done', ['Sam Sample']],
    ]);
    expect(found('wheels')).toHaveLength(2);
  });

  it('matches the email or phone on the order', () => {
    const cory = listed({
      customerName: 'Cory',
      customerEmail: 'cory@example.com',
      customerPhone: '+16145551234',
    });
    const one = [{ label: 'Done', orders: [cory] }];
    expect(searchOrders(one, 'cory@ex')).toHaveLength(1);
    expect(searchOrders(one, '614-555-1234')).toHaveLength(1);
  });

  it('finds nothing for an empty search', () => {
    expect(found('  ')).toEqual([]);
  });
});

describe('lateLabel', () => {
  const now = new Date('2026-12-26T18:00:00.000Z');
  const shipment = (createdAtIso: string) =>
    listed({ type: 'SHIPMENT', createdAtIso });

  it('flags a shipment that has waited three days', () => {
    expect(lateLabel(shipment('2026-12-23T17:00:00Z'), now)).toBe(
      'Waiting 3 days'
    );
    expect(lateLabel(shipment('2026-12-24T17:00:00Z'), now)).toBe('');
    expect(lateLabel(shipment(''), now)).toBe('');
  });

  it('flags a pick up past its time', () => {
    const pickup = (pickupAtIso: string) =>
      listed({ type: 'PICKUP', pickupAtIso });
    expect(lateLabel(pickup('2026-12-26T17:00:00Z'), now)).toBe(
      'Past pick up time'
    );
    expect(lateLabel(pickup('2026-12-26T19:00:00Z'), now)).toBe('');
    expect(lateLabel(pickup(''), now)).toBe('');
  });
});

describe('row times', () => {
  const now = new Date('2026-12-26T18:00:00.000Z'); // noon in the store

  it('says how old an order is', () => {
    expect(ageLabel('2026-12-24T18:00:00.000Z', now)).toBe('2d ago');
  });

  it('shows the time alone for a pick up due today, the day otherwise', () => {
    expect(readyLabel('2026-12-26T20:00:00.000Z', now)).toBe('2:00 PM today');
    expect(readyLabel('2026-12-28T20:00:00.000Z', now)).toBe('Dec 28, 2:00 PM');
    expect(readyLabel('', now)).toBe('');
  });
});
