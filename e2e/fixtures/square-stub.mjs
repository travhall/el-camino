// e2e/fixtures/square-stub.mjs
//
// Node preload (`node --import`) that fakes the Square Sandbox REST API at the
// global fetch layer, so the real PDP / QuickView can render and be driven in
// Playwright without credentials or network. Only requests to Square hosts are
// intercepted; everything else passes through. Real Square is never reached.
//
// Also answers Resend (POST api.resend.com/emails) so no spec can send real mail,
// and the shop's WordPress (public-api.wordpress.com; see wordpress-content.mjs),
// so news and legal pages are the same on every run.
// Covers just the endpoints the product pages and the admin use:
//   GET  /v2/catalog/list?types=ITEM|CATEGORY   (flat categories, no hierarchy)
//   GET  /v2/catalog/object/{id}            (items and images)
//   POST /v2/catalog/batch-retrieve         (images)
//   POST /v2/inventory/counts/batch-retrieve
//   POST /v2/orders/search                  (admin lists; see square-orders.mjs)
//   GET  /v2/orders/{id}
//   PUT  /v2/orders/{id}                    (answers with the updated order;
//                                            nothing is persisted between calls)
// Anything else is logged and answered with an empty object.
//
// Wire format is Square's REST JSON (snake_case); the SDK deserializes it.
//
// It also moves the local Netlify Blobs store to `.netlify/blobs-stub`, so a
// stub run never reads or writes what `pnpm dev` has saved.
import path, { dirname } from 'node:path';
import { CATEGORIES, PRODUCTS, imageUrl } from './square-catalog.mjs';
import { ORDERS, searchOrders } from './square-orders.mjs';
import { PAGES, POSTS } from './wordpress-content.mjs';

// @netlify/dev fixes the store at `.netlify/blobs-serve` and takes no option for
// it, so the path is swapped where it is built. If a new version builds it
// another way, nothing fails: check that `.netlify/blobs-stub` still appears.
const join = path.join;
path.join = (...parts) => {
  const joined = join(...parts);
  return joined.endsWith(join('.netlify', 'blobs-serve'))
    ? join(dirname(joined), 'blobs-stub')
    : joined;
};

const LOCATION_ID = process.env.PUBLIC_SQUARE_LOCATION_ID || 'LOC1';
const money = (amount) => ({ amount, currency: 'USD' });

function toItem(p) {
  const item = {
    type: 'ITEM',
    id: p.id,
    version: 1,
    item_data: {
      name: p.name,
      description: p.description,
      image_ids: p.images,
      categories: p.categoryIds.map((id) => ({ id })),
      // The related-products scorer prefers the reporting category
      ...(p.categoryIds[0]
        ? { reporting_category: { id: p.categoryIds[0] } }
        : {}),
      variations: p.variations.map((v) => ({
        type: 'ITEM_VARIATION',
        id: v.id,
        version: 1,
        item_variation_data: {
          item_id: p.id,
          name: v.name,
          ordinal: v.ordinal,
          price_money: money(v.price),
          image_ids: [],
        },
      })),
    },
  };
  // Brand is a custom attribute on the item, not part of item_data
  if (p.brand) {
    item.custom_attribute_values = {
      brand: {
        name: 'Brand',
        key: 'brand',
        type: 'STRING',
        string_value: p.brand,
      },
    };
  }
  return item;
}

const ITEMS = new Map(PRODUCTS.map((p) => [p.id, toItem(p)]));
const STOCK = new Map(
  PRODUCTS.flatMap((p) => p.variations.map((v) => [v.id, v.stock]))
);
const IMAGE_IDS = new Set(PRODUCTS.flatMap((p) => p.images));

// The fixed orders' lines: one with a photo of its own, one without.
const ORDER_VARIATIONS = new Map(
  [
    ['VAR1', [[...IMAGE_IDS][0]]],
    ['VAR2', []],
  ].map(([id, imageIds]) => [
    id,
    {
      type: 'ITEM_VARIATION',
      id,
      version: 1,
      item_variation_data: { item_id: 'NOITEM', image_ids: imageIds },
    },
  ])
);

const image = (id) => ({
  type: 'IMAGE',
  id,
  image_data: { url: imageUrl(id) },
});
const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

const realFetch = globalThis.fetch;

// Resend (outbound email). Never reaches the network, so a real API key in a
// developer's .env can never send mail from a test. Every send succeeds, except
// that a message containing a `FAILONCE-<token>` (a tracking number a spec
// typed in) is rejected the first time that token is seen and accepted after,
// and one containing `FAILALWAYS-<token>` is rejected every time. That drives
// the failed-email flow end to end (fail, show in Email issues, retry succeeds
// or fails again). Tokens must be unique per run: this set outlives a run when
// the dev server is reused.
const failedOnce = new Set();

async function resendStub(method, path, init, input, isRequest) {
  if (method !== 'POST' || path !== '/emails') {
    console.error(`[square-stub] unhandled resend ${method} ${path}`);
    return json({});
  }
  const raw = init.body ?? (isRequest ? await input.clone().text() : '');
  const token = String(raw).match(/FAIL(?:ONCE|ALWAYS)-[A-Za-z0-9]+/)?.[0];
  if (token && (token.startsWith('FAILALWAYS') || !failedOnce.has(token))) {
    failedOnce.add(token);
    return json(
      {
        statusCode: 422,
        name: 'validation_error',
        message: 'Invalid `to` field. The email address needs to be valid.',
      },
      422
    );
  }
  return json({ id: 'stub-email-id' });
}

// The two shapes the site asks for: a list (`?type=page` for pages), and one
// item by slug.
function wordpressStub(url) {
  const items = url.searchParams.get('type') === 'page' ? PAGES : POSTS;
  const slug = url.pathname.split('/posts/slug:')[1];
  if (slug === undefined && url.pathname.endsWith('/posts')) {
    return json({ found: items.length, posts: items });
  }
  const found = items.find((entry) => entry.slug === slug);
  if (found) return json(found);
  return json({ error: 'unknown_post' }, 404);
}

globalThis.fetch = async (input, init = {}) => {
  // The SDK passes a Request object; method and body live on it, not on init.
  const isRequest =
    typeof input === 'object' &&
    input !== null &&
    typeof input.clone === 'function';
  const url = new URL(
    typeof input === 'string' ? input : isRequest ? input.url : String(input)
  );
  if (url.hostname === 'public-api.wordpress.com') return wordpressStub(url);
  const isResend = url.hostname === 'api.resend.com';
  if (!isResend && !/(^|\.)squareup(sandbox)?\.com$/.test(url.hostname)) {
    return realFetch(input, init);
  }

  const method = (
    init.method || (isRequest ? input.method : 'GET')
  ).toUpperCase();
  let body = {};
  if (method !== 'GET') {
    const raw = init.body ?? (isRequest ? await input.clone().text() : '');
    try {
      body = raw ? JSON.parse(raw) : {};
    } catch {
      body = {};
    }
  }
  const path = url.pathname;

  if (isResend) return resendStub(method, path, init, input, isRequest);

  if (path === '/v2/catalog/list') {
    const types = url.searchParams.get('types');
    if (types === 'ITEM') return json({ objects: [...ITEMS.values()] });
    if (types === 'CATEGORY') {
      return json({
        objects: CATEGORIES.map((c) => ({
          type: 'CATEGORY',
          id: c.id,
          version: 1,
          category_data: { name: c.name, is_top_level: true },
        })),
      });
    }
    return json({});
  }

  if (path.startsWith('/v2/catalog/object/')) {
    const id = decodeURIComponent(path.split('/').pop());
    if (ITEMS.has(id)) return json({ object: ITEMS.get(id) });
    if (IMAGE_IDS.has(id)) return json({ object: image(id) });
    return json(
      { errors: [{ category: 'INVALID_REQUEST_ERROR', code: 'NOT_FOUND' }] },
      404
    );
  }

  if (path === '/v2/catalog/batch-retrieve') {
    const objects = (body.object_ids || []).flatMap((id) => {
      if (IMAGE_IDS.has(id)) return [image(id)];
      return ORDER_VARIATIONS.get(id) ?? [];
    });
    return json({ objects });
  }

  if (path === '/v2/inventory/counts/batch-retrieve') {
    const counts = (body.catalog_object_ids || [])
      .filter((id) => (STOCK.get(id) ?? 0) > 0)
      .map((id) => ({
        catalog_object_id: id,
        catalog_object_type: 'ITEM_VARIATION',
        state: 'IN_STOCK',
        location_id: LOCATION_ID,
        quantity: String(STOCK.get(id)),
      }));
    return json({ counts });
  }

  if (path === '/v2/orders/search') {
    // Switches for trying the admin by hand against a slow or broken Square
    // (not used by the specs, which share one server): start the server with
    //   SQUARE_STUB_ORDERS_DELAY_MS=3000   answer order searches after a delay
    //   SQUARE_STUB_ORDERS_FAIL=1          refuse order searches (a 400, which
    //                                      the SDK does not retry)
    const delay = Number(process.env.SQUARE_STUB_ORDERS_DELAY_MS || 0);
    if (delay > 0) await new Promise((r) => setTimeout(r, delay));
    if (process.env.SQUARE_STUB_ORDERS_FAIL) {
      return json(
        {
          errors: [
            {
              category: 'INVALID_REQUEST_ERROR',
              code: 'BAD_REQUEST',
              detail: 'Stub: order search is switched off',
            },
          ],
        },
        400
      );
    }
    return json({ orders: searchOrders(body) });
  }

  if (path.startsWith('/v2/orders/')) {
    const id = decodeURIComponent(path.split('/').pop());
    const order = ORDERS.find((o) => o.id === id);
    if (!order) {
      return json(
        { errors: [{ category: 'INVALID_REQUEST_ERROR', code: 'NOT_FOUND' }] },
        404
      );
    }
    if (method === 'PUT') {
      // Apply the fulfillment changes the admin sends, on a copy.
      const updates = body.order?.fulfillments ?? [];
      // A tracking number containing `FAILUPDATE-<token>` makes Square refuse the
      // update (a 400, which the SDK does not retry), so a spec can see an order
      // action fail while the order stays listed.
      if (
        updates.some((u) =>
          String(u.shipment_details?.tracking_number ?? '').includes(
            'FAILUPDATE-'
          )
        )
      ) {
        return json(
          {
            errors: [
              {
                category: 'INVALID_REQUEST_ERROR',
                code: 'BAD_REQUEST',
                detail: 'Stub refused this update',
              },
            ],
          },
          400
        );
      }
      const fulfillments = order.fulfillments.map((f) => {
        const u = updates.find((x) => x.uid === f.uid);
        if (!u) return f;
        return {
          ...f,
          ...(u.state ? { state: u.state } : {}),
          ...(u.shipment_details
            ? {
                shipment_details: {
                  ...f.shipment_details,
                  ...u.shipment_details,
                },
              }
            : {}),
        };
      });
      return json({
        order: { ...order, version: order.version + 1, fulfillments },
      });
    }
    return json({ order });
  }

  console.error(`[square-stub] unhandled ${method} ${path}${url.search}`);
  return json({});
};
