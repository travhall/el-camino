# Plan 249: **Spike**: what Tyler's order workflow is missing

> **Executor instructions**: Done (2026-11-29), from code only. Kept as a record.
> Tyler was not observed, so the answers below that need him are marked
> "unknown, ask" (the plan's STOP condition).

## Status

- **Priority**: P3
- **Effort**: S
- **Risk**: LOW
- **Depends on**: 246
- **Category**: direction
- **Planned at**: commit `aece013`, 2026-11-29

## Why this matters

The 2026-11-29 admin audit found the order pages show the minimum: no link to
the Square order, no shipped date or tracking in the completed list, no packing
slip, no sign that a new order arrived without reloading. Whether any of these
are worth building depends on how Tyler actually fulfils orders, which the code
cannot tell us. Plan 014 was an earlier spike on bulk operations and CSV export;
read it first so this does not repeat it.

## Questions to answer

1. **Link to Square.** Does the Square order URL have a stable format
   (production vs sandbox) from the order id and location id? Is a "View in
   Square" link on each card worth it, or does Tyler never open Square for orders?
2. **Packing slip / label.** Does Tyler print anything today? A print stylesheet
   for one order card (name, address, items, note) is small; a carrier label is
   not and is out of scope.
3. **Freshness.** Orders only appear on reload. Options: refresh on tab focus,
   a 60-second poll with a quiet "N new" indicator, or nothing. What does Tyler's
   day look like (is the page left open)?
4. **New-order signal.** Does `TYLER_EMAIL` already get an email per order? If
   so, is the admin signal redundant?
5. **Completed list.** Show shipped/picked-up date (not created date), tracking,
   pagination or a date filter beyond the current 50. How often does Tyler look
   back more than 50 orders?
6. **Stuck orders.** Orders that are OPEN but unpaid or without a fulfillment are
   filtered out silently (`!order.tenders?.length`). Should Tyler see a count
   ("2 unpaid carts") or is hiding them correct?

## Steps

1. Read plan 014 and the code behind Q1, Q4 and Q6.
2. Watch Tyler (or ask him to record his screen) fulfil three orders: one
   shipment, one pickup, one correction. Note every tab switch and every time
   he leaves admin.
3. Answer each question above in this file in two or three sentences, with
   evidence.
4. For each item recommended, add a README row (TODO) with effort and risk.

## STOP conditions

- Tyler cannot be observed: answer Q1, Q4 and Q6 from code, mark the rest
  "unknown, ask", and do not guess at the rest.

## Done when

Each question has an answer with evidence, and the worthwhile items are indexed
as plans.

## Findings (2026-11-29, code only)

Plan 014's own file is not in the repo or its history (only its README row,
"DONE"), so it could not be read; nothing here repeats bulk operations or CSV
export, which this plan does not cover.

1. **Link to Square.** Unverified. No Square dashboard URL exists anywhere in
   `src`, and a web search found no page that documents one with the order id in
   it. `PUBLIC_SQUARE_ENVIRONMENT` already tells the app production from sandbox,
   so choosing the host is easy once the format is known. To settle it: open one
   real order in the Square dashboard and read the address bar. Whether Tyler ever
   opens Square for an order: unknown, ask.
2. **Packing slip.** Unknown, ask whether he prints anything. The card already
   holds name, email, phone, address, items and note (`AdminOrder`), so a print
   stylesheet for one card would be small if he does.
3. **Freshness.** Unknown, ask whether the page stays open. Q4 lowers the need.
4. **New-order signal.** Already covered. `payment.updated` COMPLETED in
   `src/pages/api/webhooks/square.ts` emails `TYLER_EMAIL` for every paid
   shipping and pickup order (`sendShippingOrderNotification`,
   `sendPickupNotification`), and the email links to `/admin/orders/shipping` or
   `/pickups`. Gaps: it is sent only after the customer's confirmation succeeds
   (a failure goes to Email issues instead), and not at all when the pending-order
   blob is missing (logged as a warning). By inference, an order not made through
   the site's checkout, such as one rung up by hand in Square, never has that
   blob, so it only appears on reload. An in-admin "N new" signal is mostly
   redundant; do not build one on this evidence.
5. **Completed list.** `archive.astro` asks Square for the newest 50 by created
   date, with no paging or date filter. The card shows created date, a Shipped or
   Picked Up badge, items and total. `AdminOrder` already carries
   `trackingNumber` and `carrier`, and the archive page already shows them under
   each shipment (found while doing plan 251; this spike first said it did not),
   but the date on the card is the order's creation date, not when it shipped
   (Square's shipment details have a `shippedAt`, not mapped). How often he looks back past
   50 orders: unknown, ask.
6. **Stuck orders.** Unpaid orders are dropped by `isPaid` (no tenders) on To
   ship, Pick ups and Today alike, so the three always agree, and nothing counts
   them. `order-confirmation.astro` treats tenders as the signal that payment
   arrived, so an unpaid open order is an unfinished checkout. Recommendation:
   keep them hidden; a count would be noise unless Tyler says paid orders go
   missing.

## Recommendations

- Worth doing, small and safe without more input: show the shipped or picked-up
  date on the completed card (README row 251).
- Worth doing once the URL is confirmed: "View in Square" on each card (row 252).
- Ask Tyler before building: print slip, page freshness, how far back he looks.
  Not indexed as plans until he answers.
- Leave alone: an in-admin new-order signal, an unpaid-cart count.
