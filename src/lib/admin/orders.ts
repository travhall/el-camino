/**
 * Square order to the one shape the admin order lists show (plan 246). Shipping,
 * pick ups and completed orders used to each carry their own copy of these
 * helpers and their own mapping; they differ in only a few fields.
 *
 * Pure: no fetching, so it is unit tested with plain objects. Square SDK money
 * amounts are `bigint`; they are turned into numbers here, never stored raw.
 */
import type { Address, Order } from 'square-legacy';
import { itemLabel, variationOf } from '@/lib/square/lineItemLabel';
import { matchesContact } from './contactSearch';

export type OrderKind = 'shipping' | 'pickup' | 'completed';

export interface AdminOrderItem {
  name: string;
  /** Size, colour and so on; absent when the item has no choices. */
  variation?: string;
  qty: string;
  /** Square's catalog id for it; absent on a custom item. */
  variationId?: string;
  /** Its photo, added by orderImages.ts. */
  image?: string;
}

export interface AdminOrder {
  /** Square's id, what the action routes take. */
  orderId: string;
  /** Last 8 characters, upper case: what the admin shows and searches as "#ID". */
  shortId: string;
  createdAt: string;
  createdAtIso: string;
  /**
   * When it shipped (shipments) or was picked up (pick ups), in store time;
   * empty when Square recorded no time. Not the order date: a pre-order can
   * ship weeks after it was placed.
   */
  completedAt: string;
  completedAtIso: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  /** One line, shipments only; "No address" when Square has none. */
  address: string;
  /** The same as it goes on paper, a line each; empty when there is none. */
  addressLines: string[];
  items: AdminOrderItem[];
  /** Delivery instructions (shipping) or customer notes (pickup). */
  note: string;
  total: string;
  totalCents: number;
  /** Formatted ready-by time in store time; empty when the customer set none. */
  pickupAt: string;
  pickupAtIso: string;
  trackingNumber: string;
  carrier: string;
  type: 'SHIPMENT' | 'PICKUP';
}

const STORE_TIMEZONE = 'America/Chicago';

/** What a shipment shows when Square has no address for it. */
export const NO_ADDRESS = 'No address';

type Money = bigint | number | undefined | null;

export function toTotalCents(amount: Money): number {
  if (amount == null) return 0;
  return typeof amount === 'bigint' ? Number(amount) : amount;
}

export function formatMoney(amount: Money): string {
  return `$${(toTotalCents(amount) / 100).toFixed(2)}`;
}

export function shortId(id: string): string {
  return id.slice(-8).toUpperCase();
}

/** A calendar day in store time, so a late evening order is not tomorrow's. */
export function formatDate(iso: string | undefined): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: STORE_TIMEZONE,
  });
}

export function formatPickupAt(iso: string | null | undefined): string {
  if (!iso) return '';
  return new Date(iso).toLocaleString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: STORE_TIMEZONE,
    timeZoneName: 'short',
  });
}

/** Paid orders only: an order with no tender is an abandoned checkout. */
export function isPaid(order: Order): boolean {
  return !!order.tenders?.length;
}

/**
 * Every line item, including ones with no catalog id. Those are items rung up
 * by hand in Square (a custom charge, a repair); the lists used to drop them
 * silently, so an order could show no items at all.
 */
/**
 * Checkout charges delivery as a line with no catalog id (`buildLineItems`).
 * It is money, not something to pull off the shelf.
 */
const isDeliveryCharge = (li: {
  name?: string | null;
  catalogObjectId?: string | null;
}) => !li.catalogObjectId && li.name === 'Shipping';

export function itemsOf(order: Order): AdminOrderItem[] {
  const lines = (order.lineItems ?? []).filter((li) => !isDeliveryCharge(li));
  return lines.map((li) => {
    const variation = variationOf(li);
    return {
      name: li.name?.trim() || 'Custom item',
      ...(variation && { variation }),
      ...(li.catalogObjectId && { variationId: li.catalogObjectId }),
      qty: li.quantity ?? '1',
    };
  });
}

/**
 * Square keeps the checkout's note inside a prefixed string. Shipments say
 * "Delivery Instructions: ...", pick ups say "Customer Notes: ...". Anything
 * without the prefix is not the customer's words, so it is not shown.
 */
export function parseNote(
  raw: string | null | undefined,
  kind: OrderKind
): string {
  const text = raw ?? '';
  const match =
    kind === 'pickup'
      ? text.match(/Customer Notes:\s*(.+)$/s)
      : text.match(/^Delivery Instructions:\s*(.+)$/s);
  return match?.[1]?.trim() ?? '';
}

/** Typed by the customer, so stray spaces are trimmed ("Waterford , WI"). */
function linesOf(address: Address | undefined): string[] {
  if (!address) return [];
  const region = [address.administrativeDistrictLevel1, address.postalCode]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(' ');
  return [
    address.addressLine1,
    address.addressLine2,
    [address.locality?.trim(), region].filter(Boolean).join(', '),
  ]
    .map((line) => line?.trim() ?? '')
    .filter(Boolean);
}

/**
 * Map one Square order for a list. Returns null when the order has no
 * fulfillment of the right type, so a caller can skip it.
 */
export function toAdminOrder(order: Order, kind: OrderKind): AdminOrder | null {
  const fulfillment = order.fulfillments?.find((f) =>
    kind === 'shipping'
      ? f.type === 'SHIPMENT'
      : kind === 'pickup'
        ? f.type === 'PICKUP'
        : f.type === 'SHIPMENT' || f.type === 'PICKUP'
  );
  if (!fulfillment) return null;

  const type = fulfillment.type === 'PICKUP' ? 'PICKUP' : 'SHIPMENT';
  const shipment = fulfillment.shipmentDetails;
  const pickup = fulfillment.pickupDetails;
  const recipient =
    type === 'SHIPMENT' ? shipment?.recipient : pickup?.recipient;

  const completedAtIso =
    (type === 'SHIPMENT' ? shipment?.shippedAt : pickup?.pickedUpAt) ?? '';

  const addressLines =
    type === 'SHIPMENT' ? linesOf(shipment?.recipient?.address) : [];

  const id = order.id ?? '';
  return {
    orderId: id,
    shortId: shortId(id),
    createdAt: formatDate(order.createdAt),
    createdAtIso: order.createdAt ?? '',
    completedAt: completedAtIso ? formatDate(completedAtIso) : '',
    completedAtIso,
    customerName: recipient?.displayName ?? 'Unknown',
    customerEmail: recipient?.emailAddress ?? '',
    customerPhone: recipient?.phoneNumber ?? '',
    address: type === 'SHIPMENT' ? addressLines.join(', ') || NO_ADDRESS : '',
    addressLines,
    items: itemsOf(order),
    note: parseNote(
      type === 'SHIPMENT' ? shipment?.shippingNote : pickup?.note,
      type === 'SHIPMENT' ? 'shipping' : 'pickup'
    ),
    total: formatMoney(order.totalMoney?.amount),
    totalCents: toTotalCents(order.totalMoney?.amount),
    pickupAt: type === 'PICKUP' ? formatPickupAt(pickup?.pickupAt) : '',
    pickupAtIso: type === 'PICKUP' ? (pickup?.pickupAt ?? '') : '',
    trackingNumber: shipment?.trackingNumber ?? '',
    carrier: shipment?.carrier ?? '',
    type,
  };
}

/** "today", "yesterday", "3d ago", then a short date. */
export function ageLabel(iso: string | null, now: Date = new Date()): string {
  if (!iso) return '';
  const then = new Date(iso);
  const days = Math.floor((now.getTime() - then.getTime()) / 86_400_000);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days}d ago`;
  return formatShortDate(iso);
}

/** A shipment waiting this many days is flagged. */
export const SHIP_LATE_DAYS = 3;

/** What to flag on an open order that is running late; empty when it is not. */
export function lateLabel(order: AdminOrder, now: Date = new Date()): string {
  if (order.type === 'PICKUP') {
    return order.pickupAtIso && new Date(order.pickupAtIso) < now
      ? 'Past pick up time'
      : '';
  }
  if (!order.createdAtIso) return '';
  const days = Math.floor(
    (now.getTime() - new Date(order.createdAtIso).getTime()) / 86_400_000
  );
  return days >= SHIP_LATE_DAYS ? `Waiting ${days} days` : '';
}

/** "Dec 20", in store time. */
export function formatShortDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: STORE_TIMEZONE,
  });
}

/** When a pick up is due, short enough for a closed row. */
export function readyLabel(iso: string, now: Date = new Date()): string {
  if (!iso) return '';
  const time = new Date(iso).toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: STORE_TIMEZONE,
  });
  return formatDate(iso) === formatDate(now.toISOString())
    ? `${time} today`
    : `${formatShortDate(iso)}, ${time}`;
}

/**
 * When a pick up customer last heard from us, for a closed row: "Told Dec 12",
 * "Reminded Dec 14".
 */
export function toldLabel(
  sentAt: string | undefined,
  remindedAt: string | undefined
): string {
  const at = remindedAt ?? sentAt;
  if (!at) return '';
  return `${remindedAt ? 'Reminded' : 'Told'} ${formatShortDate(at)}`;
}

/** What is on an order, in one line for its closed row. */
export function orderSummary(order: AdminOrder): string {
  if (order.items.length === 0) return 'No items';
  return order.items
    .map(
      (i) =>
        `${Number(i.qty) > 1 ? `${i.qty}× ` : ''}${itemLabel(i.name, i.variation)}`
    )
    .join(' · ');
}

/**
 * The orders in each group whose customer, number, items or contact contain `query`.
 * Groups with no match are left out; an empty query finds nothing.
 */
export function searchOrders<G extends { orders: AdminOrder[] }>(
  groups: G[],
  query: string
): G[] {
  const q = query.trim().toLowerCase().replace(/^#/, '');
  if (!q) return [];
  return groups.flatMap((group) => {
    const orders = group.orders.filter(
      (o) =>
        [
          o.customerName,
          o.shortId,
          ...o.items.map((i) => itemLabel(i.name, i.variation)),
        ].some((text) => text.toLowerCase().includes(q)) ||
        matchesContact(q, o.customerEmail, o.customerPhone)
    );
    return orders.length ? [{ ...group, orders }] : [];
  });
}
