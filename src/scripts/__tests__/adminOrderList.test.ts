// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  init,
  describeSuccess,
  failureMessage,
  nounFor,
  sortRows,
  rowMatches,
} from '../adminOrderList';
import { init as initToast } from '../adminToast';

const ctx = { name: 'Ada Shipper', short: 'AB12CD34' };

describe('describeSuccess', () => {
  it('names the customer and the order, and says an email went out', () => {
    expect(
      describeSuccess('shipped', ctx, { ok: true, emailSent: true })
    ).toEqual({
      message: 'Marked shipped: Ada Shipper, #AB12CD34. Email sent.',
      removeCard: true,
      durationMs: 6000,
    });
  });

  it('still removes the card when only the email failed, and says where to retry', () => {
    const outcome = describeSuccess('shipped', ctx, {
      ok: true,
      emailSent: false,
      message: 'The email did not send. Send it again from Today.',
    });
    expect(outcome.removeCard).toBe(true);
    expect(outcome.message).toContain(
      'Marked shipped: Ada Shipper, #AB12CD34.'
    );
    expect(outcome.message).toContain('Today');
    expect(outcome.durationMs).toBeGreaterThan(6000);
  });

  it('says which pick up email went', () => {
    expect(
      describeSuccess('email', ctx, { ok: true, kind: 'reminder' }).message
    ).toBe('Reminder sent to Ada Shipper, #AB12CD34.');
  });

  it('describes the other actions, and keeps the card for a reminder', () => {
    expect(describeSuccess('pickedup', ctx, null).message).toBe(
      'Marked picked up: Ada Shipper, #AB12CD34. No email sent.'
    );
    expect(describeSuccess('hide', ctx, null).message).toContain(
      'Hidden: Ada Shipper, #AB12CD34.'
    );
    expect(describeSuccess('hide', ctx, null).message).toContain(
      'Done → Hidden orders'
    );
    const reminder = describeSuccess('email', ctx, null);
    expect(reminder.message).toBe(
      'Ready email sent to Ada Shipper, #AB12CD34.'
    );
    expect(reminder.removeCard).toBe(false);
  });
});

describe('failureMessage', () => {
  it("uses the server's words", () => {
    expect(
      failureMessage({ message: 'Square rejected the update.' }, 502)
    ).toBe('Square rejected the update.');
  });

  it('explains a signed-out response, and otherwise stays generic', () => {
    expect(failureMessage(null, 401)).toMatch(/signed out/i);
    expect(failureMessage(null, 500)).toMatch(/try again/i);
    expect(failureMessage({}, 500)).not.toMatch(/500/);
  });
});

describe('nounFor', () => {
  it('is singular only for exactly one', () => {
    expect(nounFor(1, 'shipment', 'shipments')).toBe('shipment');
    expect(nounFor(0, 'shipment', 'shipments')).toBe('shipments');
    expect(nounFor(2, 'shipment', 'shipments')).toBe('shipments');
  });
});

function row(data: Record<string, string>): HTMLElement {
  const el = document.createElement('div');
  el.className = 'order-row';
  for (const [k, v] of Object.entries(data)) el.dataset[k] = v;
  return el;
}

describe('sortRows / rowMatches', () => {
  const a = row({ date: '2026-11-20', customer: 'ada' });
  const b = row({ date: '2026-11-22', customer: 'hana' });
  const c = row({ date: '2026-11-21', customer: 'pat' });

  it('sorts by date, both ways', () => {
    expect(sortRows([b, c, a], 'oldest')).toEqual([a, c, b]);
    expect(sortRows([a, b, c], 'newest')).toEqual([b, c, a]);
  });

  it('leaves the order alone for an unknown key, and does not mutate its input', () => {
    const input = [c, a, b];
    expect(sortRows(input, 'nope')).toEqual([c, a, b]);
    sortRows(input, 'oldest');
    expect(input).toEqual([c, a, b]);
  });

  it('matches customer, short id and items, case-insensitively', () => {
    const r = row({
      customer: 'ada shipper',
      orderId: 'ab12cd34',
      items: 'test tee test deck',
    });
    expect(rowMatches(r, '', 'all')).toBe(true);
    expect(rowMatches(r, 'ADA', 'all')).toBe(true);
    expect(rowMatches(r, 'ab12', 'all')).toBe(true);
    expect(rowMatches(r, '#AB12', 'all')).toBe(true);
    expect(rowMatches(r, ' deck ', 'all')).toBe(true);
    expect(rowMatches(r, 'wheels', 'all')).toBe(false);
  });

  it('filters by type', () => {
    const r = row({ customer: 'ada', type: 'SHIPMENT' });
    expect(rowMatches(r, '', 'SHIPMENT')).toBe(true);
    expect(rowMatches(r, '', 'PICKUP')).toBe(false);
    expect(rowMatches(r, '', 'all')).toBe(true);
  });
});

const CARD = (id: string, name: string, short: string, extra = '') => `
  <div class="order-row" data-customer="${name.toLowerCase()}" data-order-id="${short.toLowerCase()}"
       data-items="tee" data-date="2026-11-2${id}" data-type="${id === '2' ? 'PICKUP' : 'SHIPMENT'}" data-name="${name}" data-short="${short}">
    <form method="POST" action="/api/admin/mark-shipped" data-order-action="shipped" class="ship-form">
      <input type="hidden" name="orderId" value="ORDER${id}" />
      <input name="trackingNumber" value="" />
      <select name="carrier"><option value="">Carrier</option><option value="USPS">USPS</option><option value="UPS">UPS</option><option value="FedEx">FedEx</option></select>
      <button type="submit">Mark as Shipped</button>
    </form>
    ${extra}
    <p data-order-error class="hidden" role="alert"></p>
  </div>`;

const PAGE = `
  <p><span id="order-count">3</span> pending <span id="order-noun" data-one="shipment" data-many="shipments">shipments</span></p>
  <input id="order-search" type="search" />
  <button type="button" id="order-sort" data-sort="oldest">Sort: <span data-sort-label>Oldest first</span></button>
  <div id="order-type">
    <button type="button" data-type-filter="all" aria-pressed="true">All</button>
    <button type="button" data-type-filter="SHIPMENT" aria-pressed="false">Shipped</button>
    <button type="button" data-type-filter="PICKUP" aria-pressed="false">Picked up</button>
  </div>
  <div id="orders-empty" class="hidden">Nothing left</div>
  <div id="orders-body">
    <div id="orders-list">
      ${CARD('1', 'Ada', 'AAAA1111')}
      ${CARD('2', 'Hana', 'DDDD4444')}
      ${CARD('3', 'Pat', 'PPPP2222', '<span data-ready-tag hidden>Ready email sent</span><button type="button" data-order-reminder data-order-id="ORDER3" data-confirm="Email Pat that order #PPPP2222 is ready for pickup?">Send Reminder</button><p data-ready-sent hidden></p>')}
    </div>
    <p id="no-results" class="hidden">No match</p>
  </div>
  <div id="admin-toast" style="display:none;opacity:0">
    <span id="admin-toast-message"></span><button id="admin-toast-action"></button>
    <button id="admin-toast-close"></button><div id="admin-toast-progress"></div>
  </div>`;

const $ = (sel: string) => document.querySelector(sel) as HTMLElement;
const rows = () => [...document.querySelectorAll<HTMLElement>('.order-row')];
const names = () => rows().map((r) => r.dataset.name);
const submit = (form: Element) =>
  form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
const flush = async () => {
  await vi.advanceTimersByTimeAsync(0);
  await vi.advanceTimersByTimeAsync(300);
};

describe('adminOrderList in the page', () => {
  let teardown: () => void;
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = PAGE;
    fetchMock = vi.fn();
    window.fetch = fetchMock as unknown as typeof window.fetch;
    teardown = init();
  });
  afterEach(() => {
    teardown();
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  const reply = (status: number, body: unknown) =>
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      })
    );

  it('searches, updates the count and noun, and shows "no match"', () => {
    const search = $('#order-search') as HTMLInputElement;
    search.value = 'ada';
    search.dispatchEvent(new Event('input'));
    expect($('#order-count').textContent).toBe('1');
    expect($('#order-noun').textContent).toBe('shipment');
    expect(rows().filter((r) => r.style.display !== 'none')).toHaveLength(1);

    search.value = 'zzz';
    search.dispatchEvent(new Event('input'));
    expect($('#order-count').textContent).toBe('0');
    expect($('#no-results').classList.contains('hidden')).toBe(false);

    search.value = '';
    search.dispatchEvent(new Event('input'));
    expect($('#order-count').textContent).toBe('3');
    expect($('#no-results').classList.contains('hidden')).toBe(true);
  });

  it('offers a search of every order when the typed filter finds none', () => {
    $('#no-results').innerHTML = '<a data-search-all hidden></a>';
    const search = $('#order-search') as HTMLInputElement;
    search.value = 'old sam';
    search.dispatchEvent(new Event('input'));
    const link = $('[data-search-all]') as HTMLAnchorElement;
    expect(link.hidden).toBe(false);
    expect(link.getAttribute('href')).toBe('/admin/orders/search?q=old%20sam');
    expect(link.textContent).toBe('Search all orders for “old sam”');

    search.value = '';
    search.dispatchEvent(new Event('input'));
    expect(link.hidden).toBe(true);
  });

  it('leaves a warning on the page when the shipping email fails', async () => {
    reply(200, { ok: true, emailSent: false });
    submit($('.ship-form'));
    await flush();
    await vi.advanceTimersByTimeAsync(60_000);
    const warning = $('[role="alert"]');
    expect(warning.textContent).toContain(
      "Ada, #AAAA1111 is marked shipped, but the customer's email did not send."
    );
    expect(warning.querySelector('a')?.getAttribute('href')).toBe('/admin');
  });

  it('flips between oldest and newest with one button that names the order', () => {
    const sort = $('#order-sort');
    sort.click();
    expect(names()).toEqual(['Pat', 'Hana', 'Ada']);
    expect(sort.textContent).toBe('Sort: Newest first');
    sort.click();
    expect(names()).toEqual(['Ada', 'Hana', 'Pat']);
    expect(sort.textContent).toBe('Sort: Oldest first');
  });

  it('shows one kind at a time and marks which filter is on', () => {
    const picked = $('[data-type-filter="PICKUP"]');
    picked.click();
    expect(
      rows()
        .filter((r) => r.style.display !== 'none')
        .map((r) => r.dataset.name)
    ).toEqual(['Hana']);
    expect(picked.getAttribute('aria-pressed')).toBe('true');
    expect($('[data-type-filter="all"]').getAttribute('aria-pressed')).toBe(
      'false'
    );
  });

  it('offers Undo after Hide, which puts the order back where it was', async () => {
    reply(200, { ok: true });
    const offToast = initToast();
    const form = $('.ship-form') as HTMLFormElement;
    form.dataset.orderAction = 'hide';
    const row = form.closest<HTMLElement>('.order-row')!;
    row.id = 'order-ORDER1';
    const before = names();
    submit(form);
    await flush();
    await vi.advanceTimersByTimeAsync(300);
    expect(names()).not.toContain('Ada');

    $('#admin-toast-action').click();
    await flush();
    const [url, init] = fetchMock.mock.calls.at(-1)!;
    expect(url).toBe('/api/admin/undismiss-order');
    expect(((init as RequestInit).body as FormData).get('orderId')).toBe(
      'ORDER1'
    );
    expect(names()).toEqual(before);
    expect($('#order-count').textContent).toBe('3');
    offToast();
  });

  it('picks the carrier from a tracking number as it is typed', () => {
    const form = $('.ship-form');
    const tracking = form.querySelector(
      'input[name=trackingNumber]'
    ) as HTMLInputElement;
    tracking.value = '1Z999AA10123456784';
    tracking.dispatchEvent(new Event('input', { bubbles: true }));
    expect((form.querySelector('select') as HTMLSelectElement).value).toBe(
      'UPS'
    );
  });

  it('runs an action in place: asks for JSON, removes the card, drops the count, names the order', async () => {
    reply(200, { ok: true, emailSent: true });
    submit($('.ship-form'));
    await flush();

    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toContain('/api/admin/mark-shipped');
    expect((init as RequestInit).headers).toMatchObject({
      Accept: 'application/json',
    });
    expect(((init as RequestInit).body as FormData).get('orderId')).toBe(
      'ORDER1'
    );

    expect(names()).toEqual(['Hana', 'Pat']);
    expect($('#order-count').textContent).toBe('2');
    expect($('#admin-toast-message').textContent).toBe(
      'Marked shipped: Ada, #AAAA1111. Email sent.'
    );
  });

  it('says the number of waiting orders changed once a card has gone', async () => {
    const changed = vi.fn(() => rows().length);
    document.addEventListener('admin:orders-changed', changed);
    const before = rows().length;
    reply(200, { ok: true, emailSent: true });
    submit($('.ship-form'));
    await flush();
    expect(changed).toHaveBeenCalledTimes(1);
    expect(changed.mock.results[0].value).toBe(before - 1);
    document.removeEventListener('admin:orders-changed', changed);
  });

  it('keeps the search and sort after an action', async () => {
    const search = $('#order-search') as HTMLInputElement;
    search.value = 'a'; // Ada, Hana, Pat all contain "a"
    search.dispatchEvent(new Event('input'));
    $('#order-sort').click(); // newest first

    reply(200, { ok: true, emailSent: true });
    submit($('.ship-form'));
    await flush();

    expect(search.value).toBe('a');
    expect($('#order-sort').dataset.sort).toBe('newest');
    // The first card is now Pat's (newest), so Pat is the one acted on
    expect(names()).toEqual(['Hana', 'Ada']);
  });

  it('keeps the card, its typed values and a working button when the action fails, and says why', async () => {
    const form = $('.ship-form');
    (
      form.querySelector('input[name=trackingNumber]') as HTMLInputElement
    ).value = 'TYPED-123';
    reply(502, {
      ok: false,
      message: 'Square rejected the update. Version mismatch',
    });
    submit(form);
    await flush();

    expect(names()).toEqual(['Ada', 'Hana', 'Pat']);
    expect(
      (form.querySelector('input[name=trackingNumber]') as HTMLInputElement)
        .value
    ).toBe('TYPED-123');
    const error = form
      .closest('.order-row')!
      .querySelector('[data-order-error]') as HTMLElement;
    expect(error.classList.contains('hidden')).toBe(false);
    expect(error.textContent).toBe(
      'Square rejected the update. Version mismatch'
    );
    expect($('#admin-toast').style.display).toBe('none');
  });

  it('re-enables a locked button after a failure', async () => {
    const form = $('.ship-form');
    const button = form.querySelector('button') as HTMLButtonElement;
    button.disabled = true;
    button.dataset.confirmLocked = '1';
    reply(500, { ok: false, message: 'No.' });
    submit(form);
    await flush();
    expect(button.disabled).toBe(false);
  });

  it('clears an earlier error when the action is tried again and works', async () => {
    const form = $('.ship-form');
    reply(500, { ok: false, message: 'No.' });
    submit(form);
    await flush();
    reply(200, { ok: true, emailSent: true });
    submit(form);
    await flush();
    expect(names()).toEqual(['Hana', 'Pat']);
  });

  it('says so when the server cannot be reached', async () => {
    fetchMock.mockRejectedValue(new TypeError('offline'));
    submit($('.ship-form'));
    await flush();
    const error = $('.order-row [data-order-error]');
    expect(error.textContent).toMatch(/could not reach the server/i);
    expect(names()).toHaveLength(3);
  });

  it('shows the empty state when the last card goes', async () => {
    reply(200, { ok: true, emailSent: true });
    for (const r of rows().slice(1)) r.remove();
    submit($('.ship-form'));
    await flush();
    expect(rows()).toHaveLength(0);
    expect($('#orders-body').classList.contains('hidden')).toBe(true);
    expect($('#orders-empty').classList.contains('hidden')).toBe(false);
  });

  it('sends a reminder without removing the card, and gives the button back', async () => {
    reply(200, { ok: true });
    const button = $('[data-order-reminder]') as HTMLButtonElement;
    button.click();
    expect(button.disabled).toBe(true);
    expect(button.textContent).toBe('Sending…');
    await flush();

    expect(String(fetchMock.mock.calls[0][0])).toBe(
      '/api/admin/send-pickup-reminder'
    );
    expect(
      ((fetchMock.mock.calls[0][1] as RequestInit).body as FormData).get(
        'orderId'
      )
    ).toBe('ORDER3');
    expect(names()).toHaveLength(3);
    expect(button.disabled).toBe(false);
    expect(button.textContent).toBe('Send Reminder');
    expect($('#admin-toast-message').textContent).toBe(
      'Ready email sent to Pat, #PPPP2222.'
    );
  });

  const posted = (call: number, field: string) =>
    ((fetchMock.mock.calls[call][1] as RequestInit).body as FormData).get(
      field
    );

  it('marks the row as told, then sends reminders from the same button', async () => {
    const button = $('[data-order-reminder]') as HTMLButtonElement;
    reply(200, {
      ok: true,
      saved: true,
      kind: 'ready',
      readyOn: 'Sat, Dec 26, 3:05 PM CST',
      tag: 'Told Sat',
    });
    button.click();
    await flush();

    expect($('[data-ready-tag]').hidden).toBe(false);
    expect($('[data-ready-tag]').textContent).toBe('Told Sat');
    expect($('[data-ready-sent]').textContent).toBe(
      'Sent Sat, Dec 26, 3:05 PM CST'
    );
    expect(button.textContent).toBe('Send reminder');
    expect(button.dataset.confirmAction).toBe('Send reminder');
    expect(button.getAttribute('aria-label')).toBe(
      'Email Pat a reminder about their order'
    );
    expect(button.disabled).toBe(false);

    reply(200, {
      ok: true,
      saved: true,
      kind: 'reminder',
      readyOn: 'Sat, Dec 26, 3:05 PM CST',
      remindedOn: 'Sun, Dec 27, 9:00 AM CST',
      tag: 'Reminded Sun',
    });
    button.click();
    await flush();

    expect(posted(1, 'kind')).toBe('reminder');
    expect($('[data-ready-tag]').textContent).toBe('Reminded Sun');
    expect(button.dataset.confirm).toBe(
      'Email Pat a reminder that order #PPPP2222 is waiting for pickup? The ready email went on Sat, Dec 26, 3:05 PM CST. The last reminder went on Sun, Dec 27, 9:00 AM CST.'
    );
    expect($('#admin-toast-message').textContent).toBe(
      'Reminder sent to Pat, #PPPP2222.'
    );
  });

  // Sent from another phone since this page was opened
  it('catches the row up when they were already told', async () => {
    reply(409, {
      ok: false,
      error: 'already_told',
      message: 'Already told them. Nothing was sent.',
      readyOn: 'Sat, Dec 26, 3:05 PM CST',
      tag: 'Told Sat',
    });
    const button = $('[data-order-reminder]') as HTMLButtonElement;
    button.click();
    await flush();

    expect($('.order-row:last-child [data-order-error]').textContent).toBe(
      'Already told them. Nothing was sent.'
    );
    expect($('[data-ready-tag]').textContent).toBe('Told Sat');
    expect(button.textContent).toBe('Send reminder');
    expect(button.disabled).toBe(false);
  });

  it('says so when the send could not be remembered', async () => {
    reply(200, { ok: true, saved: false, readyOn: 'Sat, Dec 26, 3:05 PM CST' });
    ($('[data-order-reminder]') as HTMLButtonElement).click();
    await flush();

    expect($('#admin-toast-message').textContent).toContain(
      'The mark on this row will be gone after a reload.'
    );
  });

  it('shows why a reminder failed, on the card', async () => {
    reply(422, { ok: false, message: 'No customer email on this order.' });
    ($('[data-order-reminder]') as HTMLButtonElement).click();
    await flush();
    expect($('.order-row:last-child [data-order-error]').textContent).toBe(
      'No customer email on this order.'
    );
  });

  it('ignores a form that is not an order action', async () => {
    document.body.insertAdjacentHTML(
      'beforeend',
      '<form id="plain" method="POST" action="/x"></form>'
    );
    const event = new Event('submit', { bubbles: true, cancelable: true });
    $('#plain').dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('stops listening after teardown', async () => {
    teardown();
    const event = new Event('submit', { bubbles: true, cancelable: true });
    $('.ship-form').dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    teardown = () => {};
  });
});
