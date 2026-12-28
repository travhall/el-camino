# Plan 264: Admin redesign

> **For agentic workers:** use superpowers:executing-plans (or
> subagent-driven-development if asked), one phase at a time. Each phase ships
> on its own.

**Status:** DONE (2026-12-27). Planned 2026-12-26 against `573e260`. Phases 1 to
4 built 2026-12-26, phases 5 and 6 on 2026-12-27. Both pick up emails were read
on staging on 2026-12-27.

**Goal:** an admin built around Tyler's jobs on a phone: four places (Today,
Orders, Posts, Shop), orders as a list that opens into a packing slip, and no
page he has to hunt for.

**Architecture:** the same Astro pages and `/api/admin` routes, with a new shell
(`navigation.ts`, `AdminLayout`), a new row component in place of the order
cards, and two new read models (the to-do list, pick-up notices). Order URLs do
not change.

**Spec:** the approved mockups, `docs/concepts/admin-redesign/round2.html`
(screens and the "What goes where" table) and `index.html` (round one). They are
gitignored, so this file states every decision that matters.

## Global constraints

- Work on `master`, no branches or PRs. Commit and push only when Travis asks.
- `pnpm check`, `pnpm lint`, `pnpm test:coverage`, `pnpm format:check` and
  `pnpm test:e2e:stub` pass at the end of every phase.
- Every customer email or Square order change asks first (`data-confirm`).
- Every new or changed `/api/admin` route calls `isAdminAuthenticated` first and
  `recordActivity` after success.
- State that must persist uses `getStore` with `consistency: 'strong'`, not
  `BlobCache`.
- Forms keep working without JavaScript where they do today.
- Look: Cabin, sentence case, filled blocks 2px apart, only pressable things
  rounded, targets at least 44px, light and dark both.
- A new page goes in `src/lib/admin/navigation.ts`.
- These URLs keep working because emails already sent link to them:
  `/admin/orders/shipping`, `/admin/orders/pickups`,
  `/admin/orders/back-in-stock`, and the old `/admin/notifications/*` stubs.

## Review focus

1. Many orders: the list stays scannable with 40 rows, search and sort still work.
2. An action fails on an open row: the row stays open, typed tracking is kept.
3. Square is down: only the parts that need it say so.
4. A long name, item list or email address at 375px: no sideways scroll.
5. The same order email is sent twice by a double tap or a stale tab.

## Order of work

| Phase | What ships                        | Needs |
| ----- | --------------------------------- | ----- |
| 1     | Order fixes on today's screens    | none  |
| 2     | New shell, Shop list, removals    | none  |
| 3     | Orders as a list                  | 1, 2  |
| 4     | Today to-do list                  | 3     |
| 5     | "It's ready" email for pick ups   | 3     |
| 6     | Shop screens and home-screen icon | 2     |

Show Tyler the mockups before phase 3. Phases 1 and 2 are safe either way.

---

## Phase 1: Order fixes

Small, on the current cards, so it helps before the redesign lands.

**Files:** `src/lib/admin/orders.ts`, `src/components/admin/OrderCard.astro`,
`src/lib/admin/auth.ts`, `src/lib/admin/__tests__/orders.test.ts`.

- [x] **Shipping is not an item.** Failing test in `orders.test.ts`: `itemsOf`
      on line items `[deck with catalogObjectId, { name: 'Shipping' } without]`
      returns only the deck; a custom charge with any other name is still listed.
      `src/lib/checkout/lineItems.ts` adds `Shipping` as a line item with no
      catalog id; filter exactly that. Do not change what checkout sends.
- [x] **Copy address.** The address in `OrderCard` becomes a `copy-btn` button
      like email and phone, `aria-label="Copy address for <name>"`. Extend the
      copy test in `e2e/admin.stub.spec.ts`.
- **Open in Square: dropped** (2026-12-26). The guessed dashboard address
      returned 404 on staging. Not worth chasing.
- [x] **Stay signed in 30 days.** `ADMIN_SESSION_TTL_SECONDS = 60 * 60 * 24 * 30`
      and its comment. Trade-off accepted: a lost phone stays signed in longer;
      changing that person's password in `ADMIN_ACCOUNTS` signs it out.

## Phase 2: Shell, Shop list, removals

**Sections** (`navigation.ts`): `today` (Today; Recent activity hidden),
`orders` (To ship, Pick up, Waiting, Done, and Email issues until phase 4),
`content` labelled **Posts** (Posts; News setup, SKU reference, Event generator
hidden), `storefront` labelled **Shop** (first item the new `/admin/shop`; hours,
banner, info, navigation, Square guide hidden), and a quiet section for developer
pages. `performance` and `help` go. Only Orders draws tabs.

**Files:** `navigation.ts` and its test, `AdminLayout.astro`, `AdminHeader.astro`,
`SectionNav.astro`, `AdminFooter.astro`, `src/scripts/adminMenu.ts`; new
`src/components/admin/BottomNav.astro`, `src/pages/admin/shop.astro`,
`src/lib/admin/help.ts`.

- [x] Navigation tests first: section ids and labels, which items have tabs, the
      title of each page, every page under `src/pages/admin` in the tree.
- [x] `BottomNav` below `lg`: four links with icons, current one filled, badge on
      Orders (to ship plus pick ups, hidden at 0 or when Square cannot be read).
      Page gets bottom padding so it covers nothing. `AdminLayout` prop
      `hideBottomNav`, set by the post editor (`content/posts/[id].astro`).
- [x] Top bar from `lg`: the same four, then Help, View site, Sign out.
- [x] Phone header: logo, **?** and **⋯**. ⋯ holds Recent activity, View site,
      Sign out (replaces the Menu button).
- [x] **?** opens a native dialog with `helpFor(pathname): { title: string; lines: string[] } | null`.
      Write two to five plain lines for Today, each Orders tab, Posts, and each
      Shop screen, taken from the five help pages before deleting them. Hidden
      where there is no entry.
- [x] Remove the visible page description everywhere (keep the meta tag).
- [x] `/admin/shop`: rows for Hours and status, Banner, Shop info, Site menu,
      Adding products in Square, each with its current value ("Closed, opens
      11am", "On: …"). A source that fails shows "Could not load" in its row.
- [x] The post list ends with a News setup row, since it loses its tab.
- [x] Delete the five Performance pages, `src/pages/api/crux-data.ts`, their
      tests and `CRUX_API_KEY` in `.env.example` and `README.md`. 301
      `/admin/performance*` to `/admin`.
- [x] Delete `help/orders`, `help/notifications`, `help/settings`; 301 to
      `/admin`. Move `help/square` under Shop. **Keep `help/products`,
      `help/wordpress`, SKU reference and Event generator** until plan 261: the
      shop still writes in WordPress until the switch. Link them from News setup.
- [x] Update the navigation, "every admin page renders" and old-URL tests in
      `e2e/admin.stub.spec.ts`. Add: at 375px the bottom bar is visible, is absent
      in the editor, and nothing scrolls sideways.

Built 2026-12-26, with these changes from the text above:

- The Orders number is fetched after load (`/api/admin/order-count`), not
  rendered, so it never delays a page and refreshes when an order leaves a list.
- Today's "Jump to" cards went now instead of in phase 4.
- The tab labels (Pick up, Waiting, Done) change in phase 3 with the lists they
  head.

---

## Phase 3: Orders as a list

**Interfaces:** new `src/components/admin/OrderRow.astro`, same props as
`OrderCard` (`order: AdminOrder`, `kind: OrderKind`, slot `actions`). It is a
`<details class="order-row">` with the same `data-*` attributes, so
`adminOrderList.ts` search, sort and actions keep working. Closed by default.

Closed row: name; `orderSummary(order): string` ("2× Test Tee M · Test Deck
8.25"); age from `ageLabel` (pick ups show the ready-by time, Done the date).
Open: quantity, item and size in a grid; note; address, email, phone with Copy;
tracking and carrier; the action; then Hide, order date and total.
From `lg`, slip left and contact and actions right.

**Files:** `OrderRow.astro` (replaces `OrderCard.astro`), `OrdersToolbar.astro`,
the four pages in `src/pages/admin/orders/`, `adminOrderList.ts`, new
`src/pages/admin/orders/search.astro` and `searchOrders` in `orders.ts`.

- [x] Tests first: `orderSummary` (quantity prefix only above 1, custom items,
      no items); `sortRows` with only oldest and newest; `searchOrders(groups, q)`
      matches name, short id and item text, ignoring case, and keeps groups.
- [x] Rows on To ship and Pick up, keeping today's confirm messages and the
      no-tracking warning. A failed action leaves the row open with what
      was typed. Success removes the row, as now.
- [x] Waiting: one row per size, open shows who and when, Send and Stop waiting.
      Send stays disabled when not in stock.
- [x] Done: the All, Shipped, Picked up filter; edit tracking in the open row;
      Hidden orders as the last row; "The 50 most recent."
- [x] Sort is one button (oldest or newest); remove the total sorts.
- [x] Search across: submitting the search box with Enter goes to
      `/admin/orders/search?q=`, which reads To ship, Pick up and Done and groups
      matches. Done covers only the 50 most recent, and the page says so.
- [x] An order with a failed email carries an "Email didn't send" mark
      (`listFailedEmails`; if that read fails, no mark and the list still loads).
- [x] Update the order-list, confirm, hide and archive tests in
      `e2e/admin.stub.spec.ts` to open the row first. Add: rows start closed; a
      failed ship keeps the row open; a search finds an order in each group.

Built 2026-12-26, with these changes from the text above:

- `OrderEntry.astro` wraps `OrderRow` with each list's actions, so the search
  page and the lists cannot drift apart. The Square reads moved to
  `orderLists.ts`.
- Enter in the search box is a plain GET form, so it works without script.
- Done rows also give the shipped or picked-up date in full once opened.
- "Open in Square" stays dropped.

## Phase 4: Today to-do list

**Interfaces:** in `today.ts`,

```ts
export type ToDo =
  | { kind: 'email'; orderId: string; name: string; emailType: string; since: string }
  | { kind: 'ship' | 'pickup'; orderId: string; name: string; summary: string; since: string }
  | { kind: 'restock'; productId: string; variationId: string; title: string; waiting: number; inStock: number };
export function loadToDo(): Promise<{
  emails: Band<ToDo[]>; orders: Band<ToDo[]>; restock: Band<ToDo[]>;
}>;
```

No band ever rejects. Order: emails, shipping oldest first, pick ups, restock.
Restock lists only sizes in stock now; unknown stock is left out.

- [x] Tests first for that order, each band failing alone, hidden and unpaid
      orders left out, and restock filtering.
- [x] Today: New post, To do, "On the site" (shop status with Close for today or
      Back to regular hours, banner), Recent activity. "Open" goes to the order's
      list with `?open=<orderId>`, which opens that row. "Tell them" on a restock
      row asks first, then posts to `send-back-in-stock`. Nothing waiting says so.
- [x] A failed-email row opens in place: the explanation
      (`explainEmailError`), tracking, raw error, Send again, Mark as handled,
      using `/api/admin/retry-failed-emails` as `email-issues.astro` does now.
      Move that page's script to `src/scripts/adminEmailIssues.ts`.
- [x] Delete the Email issues page and its tab; 301 to `/admin`. Delete
      `TodayAttention`, `AttentionCard` and the "Jump to" cards if unused.
- [x] The order mark from phase 3 links to `/admin`.
- [x] Rewrite the Today and email-issues tests in `e2e/admin.stub.spec.ts`
      (`FAILONCE-` and `FAILALWAYS-` still drive the failures).

Built 2026-12-26. The to-do types carry a little more than above (the email
address, error and tracking on an email; when a pick up is due and whether its
ready email went on an order). The "Jump to" cards were already gone.

## Phase 5: "It's ready" for pick ups

Today the only pick-up email after ordering is a reminder.

**Interfaces:** new `src/lib/admin/pickupNotices.ts`, store
`admin-pickup-notices`, one record per order:

```ts
export interface PickupNotice { orderId: string; readyAt?: string; remindedAt?: string }
export function listPickupNotices(): Promise<Record<string, PickupNotice>>;
export function recordPickupNotice(orderId: string, kind: 'ready' | 'reminder'): Promise<void>;
```

- [x] Tests first: `buildPickupReminderHtml` takes `variant: 'ready' | 'reminder'`
      and ready does not say "reminder".
- [x] `send-pickup-reminder` takes `kind`, records the mark after the send, and
      logs which was sent. If saving the mark fails, still answer success and say
      it was not saved. A second `ready` for an order answers `ok: false`,
      "Already told them", and sends nothing.
- [x] The open row shows **Send ready email** until sent, then **Send reminder**.
      The closed row shows "Told Mon" or "Reminded Tue". Both ask first and name
      the customer.
- [x] Read both emails on a phone before they go to a real customer.

Built 2026-12-27, with these changes from the text above:

- No `pickupNotices.ts`: the `admin-ready-emails` store already held records, so
  it gained `remindedAt`. The button's words are in `pickupEmail.ts`, shared by
  the server and the row script.
- `kind` and `variant` default to `ready`, so a page left open from before this
  can only send the ready email once.
- The ready email keeps its subject, `Your El Camino pickup order is ready`; the
  reminder puts `Reminder: ` before it and uses the old reminder wording.
- If the mark cannot be read, the email is sent: staff have already confirmed.

## Phase 6: Shop screens and home-screen icon

Restyle only; the routes, rules and fields do not change.

- [x] Hours: live status line; Follow hours, Open, Closed with the until date;
      one row per day that opens (open switch, times, copy to open days);
      holidays with Remove and Undo; add and past as rows. Keep `data-keep`,
      the unsaved notice and `src/lib/admin/storefront.ts` as the only rules.
- [x] Banner: switch, preview above, message with counter (200), link, end date.
      (The switch is its own row, not on the title line as mocked.)
- [x] Shop info: stacked fields; one row per social profile; add as a row.
- [x] Site menu (`storefront/navigation`): a switch each for Sale and The Shop.
- [x] Home-screen icon: `public/admin.webmanifest` (`start_url: /admin`,
      `display: standalone`) and a 180px PNG `apple-touch-icon`, linked from
      `AdminLayout` only.
- [x] Check on a real iPhone that it opens signed in; if the installed app keeps
      its own cookie, one sign-in there is expected. (Checked on staging
      2026-12-27.)
- [x] Existing Storefront e2e tests pass with rows opened first.

## Not in this plan

- The post editor and list (kept as they are).
- Removing WordPress and its helper pages (plan 261).
- Refunds, cancels and address changes (they stay in Square).
- Automatic back-in-stock sends (spike, plan 120).

## STOP conditions

- A change would need a new URL for a page an email links to.
- `getStore` is unavailable in the stub server for a new store.
- The list cannot keep the no-JavaScript forms working.
