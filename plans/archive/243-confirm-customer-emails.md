# Plan 243: Confirm before any admin click that emails customers, and stop double-submits

> **Executor instructions**: Done (2026-11-29). Kept as a record.

## Status

- **Priority**: P1
- **Effort**: S
- **Risk**: LOW
- **Depends on**: —
- **Category**: bug
- **Planned at**: commit `aece013`, 2026-11-29
- **Outcome**: Done; the README row has the details

## Why this matters

Several one-click admin buttons are irreversible and contact customers. There is
no `confirm()` or confirm dialog anywhere in `src/pages/admin`. A mis-click on
"Send Notifications" emails every subscriber of a product; a mis-click on "Mark as
Shipped" changes the Square order and sends a confirmation that cannot be recalled.

## Current state

Irreversible or customer-facing actions:

- `shipping.astro`: **Mark as Shipped** (Square state change + email). A missing
  tracking number is allowed silently ("optional").
- `pickups.astro`: **Mark as Picked Up** (Square state change; check
  `mark-pickedup.ts` for whether it emails) and **Send Reminder** (email).
- `notifications/back-in-stock.astro`: **Send Notifications** (emails all N
  subscribers and removes them). **Discontinue** already has an undo toast.
- `notifications/shop-status.astro`: **Remove** holiday (reversible by re-adding).

Forms are plain POSTs, so a double click can submit twice.

## Steps

### Step 1: Read what each action does

Read `mark-pickedup.ts` and `send-pickup-reminder.ts`; list in this plan which
emails each action sends. Do not guess in the dialog copy.

### Step 2: One small confirm script

Per `CLAUDE.md`, no page-only inline scripts. Add `src/scripts/adminConfirm.ts`
exporting `init()` and bundle it from `AdminLayout.astro` with a hoisted
`<script>`. Behavior: any `<form data-confirm="...">` opens a native `<dialog>`
(focus trapped by the platform, Escape cancels, default focus on Cancel) with the
message and a confirm button labelled from `data-confirm-action`; on confirm it
submits the form and disables the submit button to block a double click. Without
JavaScript the form submits as today. Pure helpers (message building) are
exported and unit tested.

### Step 3: Apply it with specific wording

- Mark as Shipped: "Mark Jane Doe's order #AB12CD34 shipped and email her a
  confirmation?" When tracking is empty add a warning line: "No tracking number.
  The email will not include tracking." The text reads the live input value.
- Mark as Picked Up, Send Reminder: wording from Step 1.
- Send Notifications: "Email N subscribers that <product> is back in stock? They
  are removed from the list after sending."

Do not add a dialog to Discontinue (it has undo) or to filtering and copying.

### Step 4: Tests

Unit tests for the message builders and for "form without `data-confirm` is left
alone". If plan 239 has landed, add an e2e: clicking Mark as Shipped opens the
dialog, Cancel leaves the order listed, Confirm posts once.

### Step 5: Gate

`pnpm check && pnpm lint && pnpm test:coverage` exit 0, and
`src/__tests__/inlineScripts.test.ts` still passes (the script must be hoisted,
not inline).

## STOP conditions

- A hoisted script on the admin layout is not loaded after a client-side
  navigation (admin does not use the Astro router today; if that changes, follow
  the `init()` pattern in `src/scripts/`).

## Done when

Every customer-facing admin action asks first with the specifics, and a double
click cannot send twice.
