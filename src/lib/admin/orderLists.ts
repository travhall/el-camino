/**
 * The orders each admin list shows, read from Square (plan 264). To ship, Pick
 * up, Done and the search across all three read the same way.
 */
import { squareClient } from '@/lib/square/client';
import { filterDismissed } from '@/lib/admin/dismissedOrders';
import { withItemImages } from '@/lib/admin/orderImages';
import { isPaid, toAdminOrder, type AdminOrder } from '@/lib/admin/orders';
import { listFailedEmails } from '@/lib/email/failedEmails';

/** Done shows this many of the newest. */
export const COMPLETED_LIMIT = 50;

/**
 * Search reaches further back than Done, a page at a time. The page cap keeps
 * one search inside a function's time limit.
 */
export const SEARCH_PAGE_SIZE = 500;
export const SEARCH_MAX_PAGES = 4;

const OPEN = {
  shipping: {
    fulfillmentTypes: ['SHIPMENT' as const],
    fulfillmentStates: ['PROPOSED' as const],
  },
  pickup: {
    fulfillmentTypes: ['PICKUP' as const],
    fulfillmentStates: [
      'PROPOSED' as const,
      'RESERVED' as const,
      'PREPARED' as const,
    ],
  },
};

const locationIds = () => [import.meta.env.PUBLIC_SQUARE_LOCATION_ID];

/** Open, paid and not hidden, oldest first. Throws when Square cannot be read. */
export async function loadOpenOrders(
  kind: 'shipping' | 'pickup'
): Promise<AdminOrder[]> {
  const result = await squareClient.orders.search({
    locationIds: locationIds(),
    query: {
      filter: {
        fulfillmentFilter: OPEN[kind],
        stateFilter: { states: ['OPEN'] },
      },
      sort: { sortField: 'CREATED_AT', sortOrder: 'ASC' },
    },
  });
  return withItemImages(
    await filterDismissed(
      (result.orders ?? [])
        .filter(isPaid)
        .flatMap((order) => toAdminOrder(order, kind) ?? [])
    )
  );
}

async function readCompleted(limit: number, cursor?: string) {
  const result = await squareClient.orders.search({
    locationIds: locationIds(),
    query: {
      filter: {
        fulfillmentFilter: {
          fulfillmentTypes: ['SHIPMENT', 'PICKUP'],
          fulfillmentStates: ['COMPLETED'],
        },
      },
      sort: { sortField: 'CREATED_AT', sortOrder: 'DESC' },
    },
    limit,
    ...(cursor && { cursor }),
  });
  return {
    orders: (result.orders ?? []).flatMap(
      (order) => toAdminOrder(order, 'completed') ?? []
    ),
    cursor: result.cursor,
  };
}

/** The newest finished orders. Throws when Square cannot be read. */
export async function loadCompletedOrders(): Promise<AdminOrder[]> {
  return withItemImages((await readCompleted(COMPLETED_LIMIT)).orders);
}

/**
 * Finished orders for a search, newest first. `truncated` says there are older
 * ones it did not reach. Throws when Square cannot be read.
 */
export async function loadCompletedForSearch(): Promise<{
  orders: AdminOrder[];
  truncated: boolean;
}> {
  const orders: AdminOrder[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < SEARCH_MAX_PAGES; page++) {
    const result = await readCompleted(SEARCH_PAGE_SIZE, cursor);
    orders.push(...result.orders);
    cursor = result.cursor;
    if (!cursor) break;
  }
  return { orders, truncated: Boolean(cursor) };
}

/**
 * Orders with a customer email that did not send. The mark is extra: if the
 * records cannot be read the list still loads, without it.
 */
export async function failedOrderIds(): Promise<Set<string>> {
  try {
    return new Set((await listFailedEmails()).map((r) => r.orderId));
  } catch (err) {
    console.error('[admin/orders] Could not read failed emails:', err);
    return new Set();
  }
}
