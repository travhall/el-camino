# Plan 248: Merge hours and status into one Storefront page; improve the banner and holiday forms

> **Executor instructions**: Done (2026-11-29). Kept as a record.

## Status

- **Priority**: P2
- **Effort**: M
- **Risk**: MED
- **Depends on**: 244, 245
- **Category**: direction
- **Planned at**: commit `aece013`, 2026-11-29
- **Outcome**: Done; the README row has the details

## Why this matters

"Is the shop open, and when?" is one question for Tyler but is answered on two
pages in two sections: weekly hours under Settings, overrides and holidays under
Notifications. Several forms are also harder than they need to be: recurring
holidays are typed as `MM-DD`, past one-time holidays pile up, the banner has no
live preview or character counter, and the banner preview shows even when the
banner is off or expired.

## Current state

- `settings/hours.astro` (weekly schedule), `notifications/shop-status.astro`
  (override with "revert after" date, holiday list, add-holiday form),
  `notifications/banner.astro`, `settings/{contact,social,navigation}.astro`.
- Recurring holiday input: `<input type="text" pattern="\d{2}-\d{2}"
  placeholder="MM-DD">` (`shop-status.astro:~418-425`).
- Banner `maxlength="200"` with no counter; preview block renders whenever
  `banner.text` is non-empty, regardless of `active` or `expiresAt`.
- Hours: no check that closing is after opening (verify whether `hours.ts`
  validates), no way to copy one day to others.
- Help pages and the hours page link to the current URLs.

## Steps

### Step 1: New URLs with redirects

Create `/admin/storefront/hours` (hours + status), `/admin/storefront/banner`,
`/admin/storefront/info` (contact and social, two cards on one page; the API
routes stay as they are), and keep `/admin/settings/navigation` content under
`/admin/storefront/navigation`. Leave 301 redirect stubs at every old URL (the
`orders.astro` redirect is the pattern). Update `src/lib/admin/navigation.ts`,
the Help pages, and any in-app links. `grep -rn "admin/settings\|admin/notifications"
src` should find only the redirect stubs and `back-in-stock` (which stays under
Orders or Today per plan 244; move it in the same change).

**Verify**: plan 239's smoke spec passes with the new URL list; each old URL
returns 301.

### Step 2: One page for open/closed

Top: the live status line ("Customers see: Open now, until 7 pm"). Then three
sections in order: **Weekly hours**, **Override** ("Closed for a few days"), and
**Holiday closures**. Each posts to its existing API route, so no backend change
beyond redirect targets.

### Step 3: Forms

- Recurring holiday: month `<select>` and day `<select>` (validated for the month
  length) that serialize to the existing `MM-DD`; no server change.
- Holidays list sorted by next occurrence; one-time holidays in the past go into
  a collapsed "Past (N)" group with Remove.
- Hours: "Copy this day to all open days" per row; client and server check that
  close is after open (add the server check and a test in `hours.test.ts` if
  missing).
- Banner: live preview that updates as you type, character counter, and a state
  line above it: "Live now", "Not showing: switched off" or "Not showing:
  expired on <date>". Preview is hidden when there is no text.

### Step 4: Gate

`pnpm check && pnpm lint && pnpm test:coverage && pnpm test:e2e:stub` exit 0.
Manual: set an override and a holiday, confirm the public site's open-status
badge matches (`/api/shop-status`).

## STOP conditions

- The public site or an email links to an old admin URL: keep that redirect and
  note it; do not remove stubs.
- Changing form field names would break the API tests: do not rename fields;
  adapt the UI to the existing names.

## Done when

One page answers "when are we open", every old URL still lands somewhere sensible,
and the banner page tells Tyler whether the banner is actually showing.
