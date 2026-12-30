import { describe, it, expect, vi, beforeEach } from 'vitest';

const search = vi.fn();
const filterDismissed = vi.fn();
const listFailedEmails = vi.fn();

vi.mock('@/lib/square/client', () => ({
  squareClient: { orders: { search } },
}));
vi.mock('@/lib/admin/dismissedOrders', () => ({ filterDismissed }));
vi.mock('@/lib/email/failedEmails', () => ({ listFailedEmails }));

const {
  loadOpenOrders,
  loadCompletedOrders,
  loadCompletedForSearch,
  failedOrderIds,
} = await import('../orderLists');

const order = (id: string, type: string, paid = true) => ({
  id,
  createdAt: '2026-11-20T15:00:00Z',
  tenders: paid ? [{}] : [],
  fulfillments: [{ type }],
});

beforeEach(() => {
  search.mockReset().mockResolvedValue({ orders: [] });
  filterDismissed.mockReset().mockImplementation(async (list) => list);
  listFailedEmails.mockReset().mockResolvedValue([]);
});

describe('loadOpenOrders', () => {
  it('lists paid shipments that are not hidden', async () => {
    search.mockResolvedValue({
      orders: [
        order('ORDER_A', 'SHIPMENT'),
        order('ORDER_UNPAID', 'SHIPMENT', false),
        order('ORDER_HIDDEN', 'SHIPMENT'),
      ],
    });
    filterDismissed.mockImplementation(async (list: { orderId: string }[]) =>
      list.filter((o) => o.orderId !== 'ORDER_HIDDEN')
    );
    const found = await loadOpenOrders('shipping');
    expect(found.map((o) => o.orderId)).toEqual(['ORDER_A']);
    expect(search.mock.calls[0][0].query.filter).toEqual({
      fulfillmentFilter: {
        fulfillmentTypes: ['SHIPMENT'],
        fulfillmentStates: ['PROPOSED'],
      },
      stateFilter: { states: ['OPEN'] },
    });
  });

  it('asks for every pick up still waiting', async () => {
    await loadOpenOrders('pickup');
    expect(
      search.mock.calls[0][0].query.filter.fulfillmentFilter.fulfillmentStates
    ).toEqual(['PROPOSED', 'RESERVED', 'PREPARED']);
  });

  it('lets a Square failure reach the page', async () => {
    search.mockRejectedValue(new Error('down'));
    await expect(loadOpenOrders('shipping')).rejects.toThrow('down');
  });
});

describe('loadCompletedOrders', () => {
  it('reads the 50 most recent, newest first', async () => {
    search.mockResolvedValue({ orders: [order('ORDER_C', 'PICKUP', false)] });
    const found = await loadCompletedOrders();
    expect(found.map((o) => o.type)).toEqual(['PICKUP']);
    expect(search.mock.calls[0][0]).toMatchObject({
      limit: 50,
      query: { sort: { sortOrder: 'DESC' } },
    });
  });
});

describe('loadCompletedForSearch', () => {
  it('follows the cursor through older pages', async () => {
    search
      .mockResolvedValueOnce({
        orders: [order('ORDER_NEW', 'PICKUP')],
        cursor: 'next',
      })
      .mockResolvedValueOnce({ orders: [order('ORDER_OLD', 'SHIPMENT')] });
    const found = await loadCompletedForSearch();
    expect(found.orders.map((o) => o.orderId)).toEqual([
      'ORDER_NEW',
      'ORDER_OLD',
    ]);
    expect(found.truncated).toBe(false);
    expect(search.mock.calls[1][0].cursor).toBe('next');
  });

  it('stops at the page cap and says there are older ones', async () => {
    search.mockResolvedValue({ orders: [], cursor: 'more' });
    expect((await loadCompletedForSearch()).truncated).toBe(true);
    expect(search).toHaveBeenCalledTimes(4);
  });
});

describe('failedOrderIds', () => {
  it('names the orders with an email still waiting', async () => {
    listFailedEmails.mockResolvedValue([{ orderId: 'ORDER_A' }]);
    expect((await failedOrderIds()).has('ORDER_A')).toBe(true);
  });

  it('marks nothing when the records cannot be read', async () => {
    listFailedEmails.mockRejectedValue(new Error('Blobs down'));
    expect((await failedOrderIds()).size).toBe(0);
  });
});
