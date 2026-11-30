# Plan 239: A stubbed e2e harness for the admin section

> **Executor instructions**: Done (2026-11-29). Kept as a record.

## Status

- **Priority**: P1
- **Effort**: M
- **Risk**: LOW
- **Depends on**: —
- **Category**: tests
- **Planned at**: commit `aece013`, 2026-11-29
- **Outcome**: Done; the README row has the findings

## Why this matters

Plans 240 to 248 rework nearly every admin page. Today nothing renders an admin
page in a test: the 15 admin API routes have unit tests, the pages have none,
and `e2e/` has no admin spec. A navigation or component change can break a page
that is only found when Tyler opens it. This plan builds the safety net first.

## Current state

- `playwright.stub.config.ts` runs `e2e/*.stub.spec.ts` against a dev server
  with `e2e/fixtures/square-stub.mjs` preloaded. That stub answers only catalog
  and inventory calls (`/v2/catalog/*`, `/v2/inventory/counts/batch-retrieve`).
  It does not answer `/v2/orders/*`, so `/admin/orders/*` and the dashboard
  cannot render against it.
- The config sets no `ADMIN_SECRET` or `ADMIN_PASSWORD`, so `/admin/*` answers
  503 ("Admin not configured", `src/middleware.ts`).
- The session cookie is set `secure: true` (`src/pages/api/admin-auth.ts`).
- Settings pages read Netlify Blobs (`getShopHoursRaw`, `getAnnouncementBanner`,
  `getShopStatusConfig`, `getContactInfo`). How those behave in a dev server with
  no Netlify context is not yet known.

## Steps

### Step 1: Find out what Blobs do in the stub server

Start the stub server (`pnpm test:e2e:stub` with one existing spec, or the
`webServer` command by hand), log in by hand with test values, and open
`/admin/settings/hours`, `/admin/notifications/banner`,
`/admin/notifications/shop-status`, `/admin/settings/contact`.

**Verify**: write down for each page whether it renders (with defaults) or
throws. If they throw, see STOP conditions.

### Step 2: Serve orders from the stub

In `e2e/fixtures/`, add `square-orders.mjs` with three fixed orders: one paid
SHIPMENT in `PROPOSED`, one paid PICKUP in `PROPOSED`, one `COMPLETED` shipment
with a tracking number. Teach `square-stub.mjs` to answer the three calls the
admin makes: `POST /v2/orders/search`, `GET /v2/orders/{id}`,
`PUT /v2/orders/{id}`. Look up the exact paths the `square-legacy` SDK uses for
`orders.search`, `orders.get` and `orders.update` before writing them. The
search stub must honor the fulfillment-state filter, so shipping, pickups and
archive each get their own orders.

**Verify**: `curl` the stub with the same body `shipping.astro` sends and get
only the shipment order back.

### Step 3: Admin credentials and a login helper

Add `ADMIN_SECRET` and `ADMIN_PASSWORD` to the `env` block of
`playwright.stub.config.ts` (obviously fake values, e.g. `e2e-admin-secret`).
Add `e2e/helpers/admin.ts` exporting `loginAsAdmin(page)`, which posts the
password to `/api/admin-auth` through the browser context so the cookie is set.

**Verify**: after `loginAsAdmin`, `page.goto('/admin')` stays on `/admin`. The
cookie is `Secure`; Chromium accepts it on `http://localhost`, but confirm it.

### Step 4: Write the baseline specs

`e2e/admin.stub.spec.ts`:

- Unauthenticated `/admin/orders/shipping` redirects to `/admin/login?from=...`.
- Wrong password shows the error; right password lands on `/admin`.
- **Smoke every admin page**: for each URL in `AdminNav.astro`'s
  `adminSections` plus `/admin/orders/archive`, after login the page answers
  200, has exactly one `<h1>`, and logs no console errors. Skip any page Step 1
  showed cannot render, with a comment saying why.
- Shipping page lists the stubbed shipment order; typing its customer name in
  the search box keeps it and a non-matching string hides it.
- Pickups page lists the stubbed pickup order and "Mark as Picked Up" is present.
- Archive page lists the completed order.

**Verify**: `pnpm test:e2e:stub` passes with the new spec, locally and twice in
a row (no flake).

### Step 5: Full gate

`pnpm check && pnpm lint && pnpm test:run && pnpm test:e2e:stub` all exit 0.
CI already runs `test:e2e:stub`, so no workflow change is needed.

## STOP conditions

- The settings pages throw without Netlify Blobs and cannot be made to render
  with a small test-only fallback: restrict the smoke spec to the Square-backed
  pages and the login flow, record in this plan which pages are excluded and
  why, and report. Do not add production code paths just for tests.
- The stub grows beyond what a fixed fixture can serve (state changes between
  requests): stop and report; mutation specs belong to later plans.

## Done when

Admin pages are exercised by a stub spec in CI, and plans 240 to 248 can run it
as their regression check.
