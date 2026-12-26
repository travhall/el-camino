/**
 * The orders each admin list shows, read from Square (plan 264). To ship, Pick
 * up, Done and the search across all three read the same way.
 */
import { squareClient } from '@/lib/square/client';
import { filterDismissed } from '@/lib/admin/dismissedOrders';
import { isPaid, toAdminOrder, type AdminOrder } from '@/lib/admin/orders';
import { listFailedEmails } from '@/lib/email/failedEmails';

/** Done shows, and search looks through, this many of the newest. */
export const COMPLETED_LIMIT = 50;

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
  return filterDismissed(
    (result.orders ?? [])
      .filter(isPaid)
      .flatMap((order) => toAdminOrder(order, kind) ?? [])
  );
}

/** The newest finished orders. Throws when Square cannot be read. */
export async function loadCompletedOrders(): Promise<AdminOrder[]> {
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
    limit: COMPLETED_LIMIT,
  });
  return (result.orders ?? []).flatMap(
    (order) => toAdminOrder(order, 'completed') ?? []
  );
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
