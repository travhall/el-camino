# Plan 242: Show failed customer emails in the admin and let Tyler retry them

> **Executor instructions**: Done (2026-11-29). Kept as a record.

## Status

- **Priority**: P1
- **Effort**: M
- **Risk**: LOW
- **Depends on**: —
- **Category**: bug
- **Planned at**: commit `aece013`, 2026-11-29
- **Outcome**: Done; the README row has the details

## Why this matters

When an order-confirmation or shipping email fails, the code stores a retry
record (plans 038 and 136) and the admin shows "Check Resend logs". Tyler has no
Resend access in his workflow and no screen lists the records, so the customer
silently never gets their email. Plan 136 recorded "no admin UI existed to
update".

## Current state

- `src/lib/email/failedEmails.ts`: `storeFailedEmail`, `getFailedEmail`,
  `listFailedEmails`, `deleteFailedEmail`. A record holds the order, the contact
  (email, name, fulfillment method), `failedAt`, `error`, `emailType`, and for
  shipping emails `trackingNumber` and `carrier`.
- `src/pages/api/admin/retry-failed-emails.ts`: `GET` lists, `POST {orderId}`
  retries and deletes the record on success; returns JSON.
- Writers: `webhooks/square.ts` (order confirmation) and `mark-shipped.ts`
  (shipping confirmation, redirect `?error=email&detail=...`).
- No page reads or calls any of this.

## Steps

### Step 1: Tests first

Add API tests (extend `retry-failed-emails.test.ts`): a `discard` action deletes a
record without sending; both actions reject unauthenticated callers.

### Step 2: A discard action

Add `DELETE` (or `POST` with `{orderId, action: "discard"}`; match whichever the
file's style supports) to `retry-failed-emails.ts`. Use case: the customer was
emailed by hand, or the address was wrong.

### Step 3: The page

Add `src/pages/admin/orders/email-issues.astro` and a fourth `OrdersSubNav` tab,
"Email issues", showing a count badge only when the count is above zero. Each
record is a card: customer name and email, which email (order confirmation or
shipping confirmation), order short id and date, when it failed, and the error
in plain words (map a few known Resend errors, e.g. invalid recipient, to a
sentence; show the raw string only under a "Details" disclosure). Buttons:
**Try again** (fetch to the retry route, success removes the card with a toast,
failure shows the reason inline) and **Mark as handled** (discard, with the
confirm dialog from plan 243 once it lands). Empty state: "No email problems."

### Step 4: Point the errors at it

In `shipping.astro`, change the `error=email` banner to: "The order was marked
shipped, but the customer's email did not send. Try it again from Email issues"
with a link. Remove "Check Resend logs" and the raw detail from the default view.

### Step 5: Gate

`pnpm check && pnpm lint && pnpm test:coverage` exit 0. Manually: force a failure
(unset `RESEND_API_KEY` in dev), mark the stubbed order shipped, confirm the card
appears, restore the key, press Try again, confirm the card disappears.

## STOP conditions

- `listFailedEmails` is slow or unbounded on a store with many records: add a
  cap and report before building the badge into every page (plan 247 shows the
  count on the dashboard and must not slow it).

## Done when

A failed customer email shows up in the admin within one page load, in plain
words, and can be retried or cleared without touching Resend or Netlify.
