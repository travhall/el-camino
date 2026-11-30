# Plan 241: Give "dismiss order" a button, an undo, and consistent counts

> **Executor instructions**: Done (2026-11-29). Kept as a record.

## Status

- **Priority**: P2
- **Effort**: S
- **Risk**: LOW
- **Depends on**: —
- **Category**: bug
- **Planned at**: commit `aece013`, 2026-11-29
- **Outcome**: Done; the README row has the details (storage was changed)

## Why this matters

Dismissing an order was built end to end except for the one part a person
touches. It exists to hide orders that cannot be processed, which matters now:
production is still on Square Sandbox data (plan 210), so test orders will sit in
Tyler's lists.

## Current state

- `src/lib/admin/dismissedOrders.ts`: `dismissOrder`, `filterDismissed`. Stored as
  one array under key `all` in the `admin-dismissed-orders` blob store, 90-day TTL.
  Its header says it hides test and sandbox orders and orders with bad emails.
- `src/pages/api/admin/dismiss-order.ts`: POST, takes `orderId` and `from`.
- `shipping.astro` and `pickups.astro` call `filterDismissed` and render a
  "dismissed" banner. **No page renders a form that posts to `dismiss-order`**
  (`grep -rn dismiss-order src/pages/admin` is empty).
- No way to restore a dismissed order. There is no `undismiss` or list function.
- `src/pages/admin/index.astro:35-75` counts shipping and pickup orders without
  `filterDismissed`, so once dismissal is used the dashboard count would exceed
  the list.
- `dismissOrder` is read-modify-write on one array; two quick dismissals can lose
  one. The 90-day TTL: confirm whether `BlobCache.set` refreshes it. If not, a
  dismissed order that is still open in Square reappears after 90 days.

## Steps

### Step 1: Tests first

`src/lib/admin/__tests__/dismissedOrders.test.ts` (new): dismiss then filter
removes the order; dismissing twice stores it once; `undismissOrder` makes it
reappear; `listDismissed` returns ids.

### Step 2: Library

Add `undismissOrder(orderId)` and `listDismissed()`. If the TTL does not refresh,
document it in the file header and in the Help page (Step 5) rather than
changing storage. Per-id keys to avoid the lost-update race is optional: do it
only if `BlobCache` supports key listing cheaply; otherwise note the race.

### Step 3: Buttons

On shipping and pickup cards add a quiet "Hide" button (dashed, like the existing
Remove buttons) beside the primary action, posting `orderId` and `from` to
`dismiss-order`. Helper text: "Hides this order from the list. Square is not
changed." Plan 243's confirm dialog applies to it once that lands.

### Step 4: Restore

Add `POST /api/admin/undismiss-order` (same auth, same `from` validation). On
the archive page add a collapsed "Hidden orders (N)" section listing the
dismissed ids with a "Show again" button. Resolve each id to a customer name
through `orders.batchGet` or skip names and show the short id if that call is not
already used elsewhere.

### Step 5: Dashboard counts and Help

Apply `filterDismissed` to the shipping and pickup arrays in `index.astro` before
counting (map orders to `{ orderId }`). Add two sentences to
`src/pages/admin/help/orders.astro` describing Hide and Show again.

### Step 6: Gate

`pnpm check && pnpm lint && pnpm test:coverage` exit 0.

## STOP conditions

- `orders.batchGet` for names turns the archive page slow or needs a new Square
  scope: fall back to short ids and report.

## Done when

An order can be hidden and brought back from the UI, and the dashboard count
matches the list.
