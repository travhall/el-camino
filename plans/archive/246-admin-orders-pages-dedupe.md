# Plan 246: One order list for Shipping, Pick ups and Completed, with in-place actions

> **Executor instructions**: Done (2026-11-29). Kept as a record.

## Status

- **Priority**: P2
- **Effort**: L
- **Risk**: MED
- **Depends on**: 239, 243, 245
- **Category**: tech-debt
- **Planned at**: commit `aece013`, 2026-11-29
- **Outcome**: Done; the README row has the details

## Why this matters

`shipping.astro` (375 lines) and `pickups.astro` (360) are about 85% identical,
and `archive.astro` (210) is a third variant of the same list. The money
helpers, the search and sort script and the copy-to-clipboard script exist three
or four times. Every action is a full-page POST and redirect, so Tyler loses his
search, sort and scroll position after each order, and the success message does
not say which order or customer.

## Current state

- Duplicated in all three pages: `formatMoney`, `toTotalCents`, `shortId`,
  `formatDate`, `applySort`, `applySearch`, copy buttons.
- Shipping/pickups differ in: Square filter, tone, note regex (`Delivery
  Instructions:` vs `Customer Notes:`), address vs phone and ready-by, and the
  action row.
- `.filter((li) => li.catalogObjectId)` drops line items without a catalog id
  (custom items) from every list, silently.
- `shippedId` / `completedId` query params are a workaround for Square's search
  lagging behind an update; keep the behavior, move it somewhere named.
- `back-in-stock.astro` has its own copy of the copy-to-clipboard script.

## Steps

### Step 1: Pure order mapping, tested

Create `src/lib/admin/orders.ts` with `formatMoney`, `shortId`, `formatDate` and
`toAdminOrder(squareOrder, kind)` returning one shape for all three lists
(customer, contact, address or phone, items, note, total, created, ready-by,
tracking, carrier, full id and short id). Unit test: note parsing for both
prefixes, missing recipient, bigint money, custom line items are kept (labelled
"Custom item" when unnamed), pickup time in `America/Chicago`.

### Step 2: One list component and one script

`src/components/admin/OrderCard.astro` (props: order, kind, action slot) and
`OrdersToolbar.astro` (search, sort, count, optional type filter).
`src/scripts/adminOrderList.ts` with `init()` for search, sort, count, "no
results" and copy-to-clipboard, shared by all three pages and by Back in Stock
for its copy buttons. Each page becomes the Square query, the mapping call and
the action slot.

### Step 3: Actions without leaving the page

Mark shipped, mark picked up, send reminder, hide (plan 241): submit with
`fetch` and `Accept: application/json`. On success remove the card, update the
count, toast "Marked shipped: Jane Doe, #AB12CD34. Email sent." (with "Undo"
only where the action is reversible, which these are not). On failure keep the
card and typed values and show the reason inline. Make the API routes return
JSON when asked and keep their redirects otherwise, so the forms still work with
JavaScript off. The plan 243 confirm dialog stays in front of each action.

### Step 4: Tests and gate

Extend plan 239's specs: search and sort survive an action; the count drops;
a failing action keeps the card (stub returns 500 for one order). Then
`pnpm check && pnpm lint && pnpm test:coverage && pnpm test:e2e:stub` exit 0.
Net deletion in `src/pages/admin/orders/` should exceed 500 lines.

## STOP conditions

- Removing the redirect-and-banner path changes what `mark-shipped` tests assert
  beyond adding JSON responses: stop and report rather than editing test intent.
- Square's search still lists a just-updated order on refresh: keep the
  `shippedId` filter and note it; do not build polling here.

## Done when

The three order pages share one implementation, actions happen in place with
named confirmations, and custom line items are visible.
