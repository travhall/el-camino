import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { init, ORDERS_CHANGED } from '../adminBadge';

const badges = () =>
  [...document.querySelectorAll<HTMLElement>('[data-orders-badge]')].map(
    (el) => ({
      hidden: el.hidden,
      text: el.querySelector('[data-count]')!.textContent,
    })
  );

const answer = (body: unknown, ok = true) =>
  Promise.resolve({ ok, json: () => Promise.resolve(body) } as Response);

let stop = () => {};

beforeEach(() => {
  const badge =
    '<span data-orders-badge hidden><span data-count></span></span>';
  document.body.innerHTML = badge + badge;
});

afterEach(() => {
  stop();
  vi.unstubAllGlobals();
});

describe('the orders badge', () => {
  it('fills every badge with what is waiting', async () => {
    vi.stubGlobal('fetch', () => answer({ ok: true, count: 5 }));
    stop = init();
    await vi.waitFor(() =>
      expect(badges()).toEqual([
        { hidden: false, text: '5' },
        { hidden: false, text: '5' },
      ])
    );
  });

  it('stays hidden with nothing waiting', async () => {
    const fetch = vi.fn(() => answer({ ok: true, count: 0 }));
    vi.stubGlobal('fetch', fetch);
    stop = init();
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(badges()[0].hidden).toBe(true);
  });

  it('counts again after an order leaves, and hides if it cannot', async () => {
    const fetch = vi
      .fn()
      .mockImplementationOnce(() => answer({ ok: true, count: 5 }))
      .mockImplementationOnce(() => answer({ ok: false }, false));
    vi.stubGlobal('fetch', fetch);
    stop = init();
    await vi.waitFor(() => expect(badges()[0].hidden).toBe(false));
    document.dispatchEvent(new CustomEvent(ORDERS_CHANGED));
    await vi.waitFor(() => expect(badges()[0].hidden).toBe(true));
  });

  it('remembers the numbers for the next page, until it cannot count', async () => {
    const fetch = vi
      .fn()
      .mockImplementationOnce(() =>
        answer({ ok: true, count: 5, shipping: 3, pickup: 2 })
      )
      .mockImplementationOnce(() => Promise.reject(new Error('left the page')))
      .mockImplementationOnce(() => answer({ ok: false }, false));
    const written: string[] = [];
    vi.spyOn(document, 'cookie', 'set').mockImplementation((value) => {
      written.push(value);
    });
    vi.stubGlobal('fetch', fetch);
    stop = init();
    await vi.waitFor(() => expect(written).toHaveLength(1));
    expect(written[0]).toContain('admin-orders=5.3.2;');

    // No answer at all: the number drawn stays, and so does the memory of it.
    document.dispatchEvent(new CustomEvent(ORDERS_CHANGED));
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
    expect(badges()[0].hidden).toBe(false);
    expect(written).toHaveLength(1);

    document.dispatchEvent(new CustomEvent(ORDERS_CHANGED));
    await vi.waitFor(() => expect(written).toHaveLength(2));
    expect(written[1]).toContain('max-age=0');
  });

  it('asks nothing on a page with no badge', () => {
    document.body.innerHTML = '';
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    stop = init();
    expect(fetch).not.toHaveBeenCalled();
  });
});
