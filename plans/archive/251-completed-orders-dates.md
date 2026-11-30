# Plan 251: Completed orders say when they shipped or were picked up

> **Executor instructions**: Done (2026-11-29). Kept as a record. No plan file was
> written first; the README row was the plan.

## Status

- **Priority**: P3
- **Effort**: S
- **Risk**: LOW
- **Depends on**: 246, 249
- **Category**: direction

## Outcome

The Completed orders list showed only the date the order was placed, so a pre-order
that shipped weeks later looked old. Each card now reads "Ordered Nov 10, 2026" and a
badge "Shipped Nov 12, 2026" or "Picked up Nov 23, 2026", from Square's
`shipmentDetails.shippedAt` and `pickupDetails.pickedUpAt` (`completedAt` and
`completedAtIso` on `AdminOrder`). When Square recorded no time the badge is just
"Shipped" or "Picked up", as before.

**Plan 249 was wrong about tracking.** It said the completed card did not show the
tracking number. The archive page already shows carrier and number under every
shipment (plan 240), so only the date was missing. The 249 record is corrected.

**Also changed**: `formatDate` in `src/lib/admin/orders.ts` now names the day in store
time (`America/Chicago`). It used the server's zone, so an order placed at 9:30 pm in
Chicago was dated the next day on a UTC server. This applies to every date on the three
order lists, and is tested.

**Not done**: sorting by the completed date (the list is still the 50 newest orders by
created date, which is what Square's search sorts on), and paging past 50.

## Verification

Unit tests for the mapping (both kinds, none recorded, store-time day), one stub e2e spec
(the DONE fixture now has a `shipped_at`; the spec fails if the badge loses the date),
check 0 errors, lint clean, stub e2e 171 passed. Not looked at in a browser, so the
header's wrapping on a 375 px screen is unchecked.
