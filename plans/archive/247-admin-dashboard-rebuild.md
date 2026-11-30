# Plan 247: Rebuild the admin dashboard as "Today"

> **Executor instructions**: Done (2026-11-29). Kept as a record.

## Status

- **Priority**: P2
- **Effort**: M
- **Risk**: LOW
- **Depends on**: 241, 242, 244, 245
- **Category**: direction
- **Planned at**: commit `aece013`, 2026-11-29
- **Outcome**: Done; the README row has the details

## Why this matters

The dashboard is the first screen Tyler sees. Today it says "Admin tools for
performance monitoring and content management", leads with three useful count
cards, then shows Core Web Vitals and a grid of six developer tool cards (one a
duplicate of the shipping card). It does not say whether the shop is open now,
whether the announcement banner is live, or whether any customer email failed.

## Current state

- `src/pages/admin/index.astro` (798 lines): three Square/blob fetches in
  parallel, awaited in frontmatter, so nothing renders until the slowest
  returns. The page cannot show anything while Square is slow.
- Counts ignore dismissed orders (fixed in plan 241) and count only; no link
  straight to the oldest order.
- A `CRUX_API_KEY` setup message and CWV loader script live on the page.
- `resolveShopStatus` / `getShopStatusConfig` and `getAnnouncementBanner` already
  exist and are what the public site uses.

## Steps

### Step 1: Decide the layout (short, in this plan)

"Today" in three bands:

1. **Needs attention**: To ship, Pick ups, Back in stock, Email issues. Each shows
   the count and the age of the oldest; a zero reads as a calm "All caught up",
   not a warning. Email issues is hidden at zero.
2. **Storefront right now**: "Shop is Open now, until 7 pm (regular hours)" or
   "Closed (holiday: Thanksgiving)" or "Forced open until Dec 2", with a link to
   the hours page and a one-click **Close shop for today** that posts the
   existing override (behind the plan 243 dialog). Banner: "Live: <text>",
   "Scheduled/expired", or "Off", with a link.
3. **Quick links**: the four jobs from plan 244, plus a small "Dev tools" link.

Core Web Vitals and the tool grid leave this page. Performance remains under
Dev tools.

### Step 2: Render the shell first

Move each band's data into an async Astro component so the page shell and the
fast bands (storefront status, banner: blob reads) stream first and the Square
bands follow; each band catches its own failure and shows "Could not reach
Square. Try again." with a reload link, not a developer hint.

### Step 3: Reuse, don't re-derive

Count fetches use the helpers from plan 246 (`src/lib/admin/orders.ts`) and
`filterDismissed`; the email count uses `listFailedEmails` from plan 242 with the
cap noted there.

### Step 4: Check it is not cached

Admin pages must not be served from the CDN. Confirm no
`Netlify-CDN-Cache-Control` is set for `/admin/*`; add `Cache-Control: private,
no-store` in the admin layout path or middleware if absent, and say which in the
PR. Do not add a `durable` header here (see `CLAUDE.md`).

### Step 5: Gate

`pnpm check && pnpm lint && pnpm test:coverage && pnpm test:e2e:stub` exit 0.
Preview check: Square failing (stub 500) still renders the other bands.

## STOP conditions

- Streaming async components do not work with the Netlify adapter in this
  version: render synchronously with `Promise.allSettled` as today and report;
  do not hand-roll client fetches for the counts.
- Tyler says he does look at Core Web Vitals: keep one small tile, in the third
  band, linking to Performance.

## Done when

The first screen answers "what needs me, and what do customers see right now",
renders without waiting on Square, and shows no developer tooling.
