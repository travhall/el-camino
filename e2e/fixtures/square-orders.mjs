// e2e/fixtures/square-orders.mjs
//
// Fixed Square orders for the admin e2e specs (see square-stub.mjs). Wire
// format is Square's REST JSON (snake_case); the SDK deserializes it.
//
// Four orders, one per admin list plus one to hide:
//   SHIP  - paid SHIPMENT, fulfillment PROPOSED   -> /admin/orders/shipping
//   PICK  - paid PICKUP, fulfillment PROPOSED     -> /admin/orders/pickups
//   DONE  - paid SHIPMENT, fulfillment COMPLETED  -> /admin/orders/archive
//   HIDE  - paid SHIPMENT, fulfillment PROPOSED   -> /admin/orders/shipping
//           (only the Hide / Show again specs act on it; it also carries two
//           custom line items with no catalog id, one of them unnamed)
//
// Customer details are synthetic. Names are distinct so specs can search for
// them; the last 8 characters of each id are what the admin shows as "#ID".

const LOCATION_ID = process.env.PUBLIC_SQUARE_LOCATION_ID || 'LOC1';
const money = (amount) => ({ amount, currency: 'USD' });
const paid = (amount) => [
  { id: 'TENDER1', type: 'CARD', amount_money: money(amount) },
];

export const SHIP = {
  id: 'ORDERSHIPAAAA1111',
  location_id: LOCATION_ID,
  version: 1,
  state: 'OPEN',
  created_at: '2026-11-20T15:00:00.000Z',
  line_items: [
    {
      uid: 'li1',
      name: 'Test Tee',
      variation_name: 'Black, M',
      quantity: '2',
      catalog_object_id: 'VAR1',
    },
    {
      uid: 'li2',
      name: 'Test Deck',
      variation_name: '8.25',
      quantity: '1',
      catalog_object_id: 'VAR2',
    },
  ],
  total_money: money(12500),
  tenders: paid(12500),
  fulfillments: [
    {
      uid: 'FULFILLSHIP1',
      type: 'SHIPMENT',
      state: 'PROPOSED',
      shipment_details: {
        recipient: {
          display_name: 'Ada Shipper',
          email_address: 'ada.shipper@example.com',
          address: {
            address_line_1: '1 Test Street',
            locality: 'Austin',
            administrative_district_level_1: 'TX',
            postal_code: '78701',
          },
        },
        shipping_note: 'Delivery Instructions: Leave on the porch',
      },
    },
  ],
};

export const PICK = {
  id: 'ORDERPICKBBBB2222',
  location_id: LOCATION_ID,
  version: 1,
  state: 'OPEN',
  created_at: '2026-11-21T16:00:00.000Z',
  line_items: [
    {
      uid: 'li1',
      name: 'Test Wheels',
      variation_name: '54mm',
      quantity: '1',
      catalog_object_id: 'VAR3',
    },
  ],
  total_money: money(4500),
  tenders: paid(4500),
  fulfillments: [
    {
      uid: 'FULFILLPICK1',
      type: 'PICKUP',
      state: 'PROPOSED',
      pickup_details: {
        recipient: {
          display_name: 'Pat Pickup',
          email_address: 'pat.pickup@example.com',
          phone_number: '+15125550100',
        },
        note: 'Customer Notes: Coming after work',
        pickup_at: '2026-11-22T23:00:00.000Z',
      },
    },
  ],
};

export const DONE = {
  id: 'ORDERDONECCCC3333',
  location_id: LOCATION_ID,
  version: 3,
  state: 'COMPLETED',
  created_at: '2026-11-10T14:00:00.000Z',
  line_items: [
    {
      uid: 'li1',
      name: 'Test Bearings',
      // What Square calls the only variation: the admin leaves it out
      variation_name: 'Regular',
      quantity: '1',
      catalog_object_id: 'VAR4',
    },
  ],
  total_money: money(3000),
  tenders: paid(3000),
  fulfillments: [
    {
      uid: 'FULFILLDONE1',
      type: 'SHIPMENT',
      state: 'COMPLETED',
      shipment_details: {
        shipped_at: '2026-11-12T16:00:00.000Z',
        carrier: 'USPS',
        tracking_number: '9400111899223344556677',
        recipient: {
          display_name: 'Cory Complete',
          email_address: 'cory.complete@example.com',
          address: {
            address_line_1: '2 Test Avenue',
            locality: 'Dallas',
            administrative_district_level_1: 'TX',
            postal_code: '75201',
          },
        },
      },
    },
  ],
};

// A second pending shipment that only the Hide/Show again specs touch, so
// hiding it cannot disturb specs that expect SHIP to be listed.
export const HIDE = {
  id: 'ORDERHIDEDDDD4444',
  location_id: LOCATION_ID,
  version: 1,
  state: 'OPEN',
  created_at: '2026-11-22T17:00:00.000Z',
  line_items: [
    {
      uid: 'li1',
      name: 'Test Stickers',
      variation_name: 'Large',
      quantity: '1',
      catalog_object_id: 'VAR5',
    },
    // Rung up by hand in Square, so no catalog id (plan 246 keeps these)
    { uid: 'li2', name: 'Deck regrip', quantity: '1' },
    { uid: 'li3', quantity: '1' },
  ],
  total_money: money(500),
  tenders: paid(500),
  fulfillments: [
    {
      uid: 'FULFILLHIDE1',
      type: 'SHIPMENT',
      state: 'PROPOSED',
      shipment_details: {
        recipient: {
          display_name: 'Hana Hideable',
          email_address: 'hana.hideable@example.com',
          address: {
            address_line_1: '3 Test Lane',
            locality: 'Houston',
            administrative_district_level_1: 'TX',
            postal_code: '77001',
          },
        },
      },
    },
  ],
};

export const ORDERS = [SHIP, PICK, DONE, HIDE];

/**
 * Apply the part of Square's SearchOrders filter the admin uses:
 * fulfillment_filter (types and states) and state_filter (order states).
 * Results are sorted by created_at per `sort.sort_order` (default ASC).
 */
export function searchOrders(body = {}) {
  const filter = body.query?.filter ?? {};
  const types = filter.fulfillment_filter?.fulfillment_types;
  const states = filter.fulfillment_filter?.fulfillment_states;
  const orderStates = filter.state_filter?.states;

  let result = ORDERS.filter((o) => {
    if (orderStates && !orderStates.includes(o.state)) return false;
    if (!types && !states) return true;
    return o.fulfillments.some(
      (f) =>
        (!types || types.includes(f.type)) &&
        (!states || states.includes(f.state))
    );
  });

  result = [...result].sort((a, b) => a.created_at.localeCompare(b.created_at));
  if (body.query?.sort?.sort_order === 'DESC') result.reverse();
  if (typeof body.limit === 'number') result = result.slice(0, body.limit);
  return result;
}
