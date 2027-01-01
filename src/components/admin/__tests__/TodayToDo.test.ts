/**
 * @vitest-environment node
 */
import { describe, it, expect } from 'vitest';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { Window } from 'happy-dom';
import TodayToDo from '@/components/admin/TodayToDo.astro';
import type { loadToDo } from '@/lib/admin/today';

type ToDoData = Awaited<ReturnType<typeof loadToDo>>;

const email = {
  kind: 'email' as const,
  orderId: 'ORDERSHIPAAAA1111',
  name: 'Ada Shipper',
  emailType: 'shipping-confirmation' as const,
  since: new Date().toISOString(),
  email: 'ada.shipper@example.com',
  error: 'Resend failed: {"name":"validation_error","message":"Invalid `to`"}',
  tracking: 'USPS 9400',
};
const order = {
  orderId: 'ORDERSHIPAAAA1111',
  shortId: 'AAAA1111',
  createdAt: '',
  createdAtIso: new Date().toISOString(),
  completedAt: '',
  completedAtIso: '',
  customerName: 'Ada Shipper',
  customerEmail: 'ada.shipper@example.com',
  customerPhone: '+15125550100',
  address: '1 Test St',
  addressLines: [],
  items: [{ name: 'Test Tee', variation: 'M', qty: '2' }],
  note: '',
  total: '$45.00',
  totalCents: 4500,
  pickupAt: '',
  pickupAtIso: '',
  trackingNumber: '',
  carrier: '',
  type: 'SHIPMENT' as const,
};
const ship = { kind: 'ship' as const, order };
const pickup = {
  kind: 'pickup' as const,
  order: {
    ...order,
    orderId: 'ORDERPICKBBBB2222',
    shortId: 'BBBB2222',
    customerName: 'Pat Pickup',
    pickupAt: 'Mon, Nov 23, 2:00 PM CST',
    pickupAtIso: '2026-11-23T20:00:00.000Z',
    type: 'PICKUP' as const,
  },
  readySentAt: '2026-11-21T18:00:00.000Z',
};
const restock = {
  kind: 'restock' as const,
  productId: 'p1',
  variationId: 'v1',
  title: 'Test Tee, Black S',
  waiting: 2,
  inStock: 5,
};

const data = (over: Partial<ToDoData> = {}): ToDoData => ({
  emails: { ok: true, value: [] },
  orders: { ok: true, value: [] },
  restock: { ok: true, value: [] },
  ...over,
});

async function render(value: ToDoData) {
  const container = await AstroContainer.create();
  const html = await container.renderToString(TodayToDo, {
    props: { data: Promise.resolve(value) },
  });
  const window = new Window();
  window.document.body.innerHTML = html;
  return window.document;
}

const text = (el: { textContent: string | null }) =>
  el.textContent!.replace(/\s+/g, ' ').trim();

describe('TodayToDo', () => {
  it('says so when nothing is waiting', async () => {
    const document = await render(data());
    const empty = document.querySelector('#todo-empty')!;
    expect(empty.hasAttribute('hidden')).toBe(false);
    expect(text(empty)).toContain('Nothing waiting.');
    expect(document.querySelectorAll('[data-todo-row]')).toHaveLength(0);
  });

  it('lists emails, then orders, then sizes that are back', async () => {
    const document = await render(
      data({
        emails: { ok: true, value: [email] },
        orders: { ok: true, value: [ship, pickup] },
        restock: { ok: true, value: [restock] },
      })
    );
    const titles = [...document.querySelectorAll('[data-todo-row] h3')].map(
      text
    );
    expect(titles).toEqual([
      'Ada Shipper, shipping confirmation',
      'Ship to Ada Shipper',
      'Pick up: Pat Pickup',
      'Test Tee, Black S is back',
    ]);
    expect(document.querySelector('#todo-empty')!.hasAttribute('hidden')).toBe(
      true
    );
  });

  it('can finish an order without leaving Today', async () => {
    const document = await render(
      data({ orders: { ok: true, value: [ship, pickup] } })
    );
    const [shipRow, pickRow] = document.querySelectorAll(
      'details[data-todo-row]'
    );
    expect(
      shipRow.querySelector('form[data-order-action="shipped"]')
    ).not.toBeNull();
    expect(
      pickRow.querySelector('form[data-order-action="pickedup"]')
    ).not.toBeNull();
    expect(text(pickRow.querySelector('summary')!)).toContain('Told');
  });

  it('keeps everything needed to fix a failed email inside its row', async () => {
    const document = await render(
      data({ emails: { ok: true, value: [email] } })
    );
    const row = document.querySelector(
      'details[data-todo-row]:not(.order-row)'
    )!;
    expect(row.hasAttribute('open')).toBe(false);
    expect(row.getAttribute('data-order-id')).toBe(email.orderId);
    expect(text(row)).toContain("email address isn't valid");
    expect(text(row)).toContain('#AAAA1111');
    expect(text(row)).toContain('Tracking: USPS 9400');
    expect(row.querySelector('[data-copy]')!.getAttribute('data-copy')).toBe(
      email.email
    );
    expect(text(row.querySelector('pre')!)).toContain('validation_error');
    expect(text(row.querySelector('[data-email-action="retry"]')!)).toBe(
      'Send again'
    );
    expect(
      row
        .querySelector('[data-email-action="discard"]')!
        .getAttribute('data-confirm')
    ).toContain('removed from this list without being sent');
  });

  it('asks before telling the people waiting, and comes back to Today', async () => {
    const document = await render(
      data({ restock: { ok: true, value: [restock] } })
    );
    const form = document.querySelector('form')!;
    expect(form.getAttribute('action')).toBe('/api/admin/send-back-in-stock');
    expect(form.getAttribute('data-confirm')).toContain('Email 2 people');
    expect(
      form.querySelector('input[name="from"]')!.getAttribute('value')
    ).toBe('/admin');
    expect(text(document.querySelector('[data-todo-row]')!)).toContain(
      '2 waiting · 5 in stock'
    );
    expect(text(form.querySelector('button')!)).toBe('Email 2 people');
  });

  it('says what could not be loaded and does not claim all is quiet', async () => {
    const document = await render(
      data({
        emails: { ok: false },
        orders: { ok: false },
        restock: { ok: false },
      })
    );
    const body = text(document.body as unknown as { textContent: string });
    expect(body).toContain('Could not load failed emails.');
    expect(body).toContain('Could not load orders.');
    expect(body).toContain('Could not check who is waiting.');
    expect(document.querySelector('#todo-empty')).toBeNull();
  });
});
