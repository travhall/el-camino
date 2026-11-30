# Plan 240: Make "correct tracking" usable, and stop it claiming an email was sent

> **Executor instructions**: Done (2026-11-29). Kept as a record.

## Status

- **Priority**: P1
- **Effort**: S
- **Risk**: LOW
- **Depends on**: 239 (soft: for the e2e check)
- **Category**: bug
- **Planned at**: commit `aece013`, 2026-11-29
- **Outcome**: Done; the README row has the details

## Why this matters

Plan 173 added a way to fix tracking on an order already marked shipped. As
built, Tyler cannot use it, and when it works it tells him something false.

## Current state

- `src/pages/admin/orders/shipping.astro:143-174`: a `<details>` form with a
  free-text **Order ID** field posting to `/api/admin/mark-shipped`.
- `mark-shipped.ts` calls `squareClient.orders.get({ orderId })`, which needs the
  full Square order id. Every admin screen shows and copies only the 8-character
  `shortId` (`shipping.astro:17`, `:229-231`). Nothing shows the full id, so the
  form can only be filled from the Square dashboard.
- On the amend path (`mark-shipped.ts:~118-145`) the success redirect is
  `/admin/orders/shipping?shipped=1&shippedId=...`. That page renders "Order
  marked as shipped — shipping confirmation sent to customer." The amend path
  deliberately sends no email (comment at `mark-shipped.ts:~98-104`), so the
  banner is false.
- `archive.astro` lists completed shipments but loads no tracking number or
  carrier, so Tyler cannot see what is on file before correcting it.

## Steps

### Step 1: Tests first

In `src/pages/api/admin/__tests__/mark-shipped.test.ts` add:

- Amending a COMPLETED shipment redirects with `tracking=updated`, not
  `shipped=1`.
- A `from` field of `/admin/orders/archive` is honored; any value not starting
  with `/admin/orders/` falls back to `/admin/orders/shipping` (same rule as
  `dismiss-order.ts`).

**Verify**: both fail on the current code.

### Step 2: Honor `from` and report truthfully

In `mark-shipped.ts`, read `from` (validated as above) and use it for the amend
path's success and error redirects. Amend success redirects to
`${from}?tracking=updated`. The normal ship path keeps `shipped=1&shippedId=`.

### Step 3: Put the amend action where the order is

In `archive.astro`, read `shipmentDetails.trackingNumber` and `carrier` for
SHIPMENT rows and show them ("USPS 9400…", or "No tracking on file"). Add an
"Edit tracking" `<details>` on each shipped row: tracking input, carrier select
(reuse the carrier list and the carrier auto-detect from `shipping.astro`),
hidden `orderId` (the full id), hidden `from=/admin/orders/archive`, and a note
"Updates Square only. The customer is not emailed again."

Show a "Tracking updated." banner on `?tracking=updated`.

### Step 4: Remove the old form

Delete the "Correct tracking on a shipped order" `<details>` from
`shipping.astro`, and the `shippedId`/`amend` leftovers it alone used.

**Verify**: `grep -n "amend-order-id" src` finds nothing.

### Step 5: Gate

`pnpm check && pnpm lint && pnpm test:coverage` exit 0. If 239 has landed,
extend its archive spec: the completed order shows its tracking number and an
Edit tracking control.

## STOP conditions

- Square's order search does not return `trackingNumber` on completed shipments
  (check the stub-free real response shape in the SDK types first): stop and
  report; the display half then needs a different data source.

## Done when

Tyler can fix tracking from the completed order's own row, sees what is on file,
and is told the truth about the email.
