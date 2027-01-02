# Plan 210: Launch readiness: switch production from Square Sandbox to real orders

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving on. If
> anything in "STOP conditions" occurs, stop and report; do not improvise.
> When done, update this plan's status row in `plans/README.md`.

## Status

- **Priority**: P1
- **Effort**: M
- **Risk**: HIGH
- **Depends on**: Tyler agreeing the redesign (see "Before starting")
- **Category**: launch
- **Planned at**: commit `2ba4b13`, 2026-11-16. Rewritten 2026-12-30.

## Why this matters

`www.elcaminoskateshop.com` is publicly reachable but on Square Sandbox data and
old code. Before a real customer pays it needs current code, production Square
credentials, its own webhook, the shop's content, and one proven order each way.

This plan changes no source code except Step 8, if chosen.

## Current state (checked 2026-12-30)

- Production builds from the fork `ElCaminoBoardShop/el-camino` (a personal
  account), at `ad2999d` (2026-09-05), 270 commits behind and none ahead.
- Releasing is "Sync fork" (`docs/adr/0002-keep-the-fork-sync-to-release.md`).
- Staging and production are separate Netlify sites. Blobs data (posts, photos,
  admin settings, signups), environment variables and Square webhook
  subscriptions are per site.
- The webhook checks its signature against the full request URL
  (`src/pages/api/webhooks/square.ts`), so a subscription only validates on the
  exact host it was created for. If `SQUARE_WEBHOOK_SIGNATURE_KEY` is unset the
  webhook answers 200 and does nothing: no emails, no stock refresh, no error.
- Staging sends mail from Resend's test sender, which reaches only the Resend
  account's own inbox.
- Plan 186's blob smoke tests were never run on a deployed site.

## Before starting

**Leave production as it is until Tyler has compared it with staging and agreed
the design.** Do not sync the fork before then.

## Part A: production accounts (Tyler, or Travis with Tyler's access)

Travis has access to Tyler's GitHub and Square. Netlify and Resend access not
confirmed.

1. **Square production application**: copy the production access token, the
   application id and the shop's location id.
2. **Netlify environment variables** on the production site. Compare with
   `.env.example`. Set `SQUARE_ACCESS_TOKEN`, `PUBLIC_SQUARE_APP_ID`,
   `PUBLIC_SQUARE_LOCATION_ID`, `PUBLIC_SQUARE_ENVIRONMENT=production`,
   `RESEND_API_KEY`, `EMAIL_FROM`, `TYLER_EMAIL`, `ADMIN_PASSWORD`,
   `ADMIN_SECRET`, `ADMIN_ACCOUNTS` (a password per person), `WARMUP_SECRET`,
   and all three `CLOUDINARY_*` if posts are to
   hold video. Use new passwords and secrets, not the staging ones. In
   Cloudinary turn on "Strict transformations".
3. **Square webhook subscription** (production application), URL
   `https://www.elcaminoskateshop.com/api/webhooks/square`, events
   `payment.updated`, `inventory.count.updated`, `catalog.version.updated`. Put
   its signature key in `SQUARE_WEBHOOK_SIGNATURE_KEY`.
4. **Resend**: verify the shop's domain and use an address on it in
   `EMAIL_FROM`.

## Part B: release and verify (Travis)

### Step 0: Copy the content, before the release

The new code has no WordPress: it shows only what is in the site's own store,
and the four legal pages can be made no other way. The code production runs now
ignores that store, so fill it first and News is never empty.

Back up staging, then look at the list, then copy to production:

```bash
NETLIFY_SITE_ID=<staging id> NETLIFY_AUTH_TOKEN=<token> node scripts/backup-content.mjs
```

```bash
NETLIFY_SITE_ID=<production id> NETLIFY_AUTH_TOKEN=<token> node scripts/restore-content.mjs backups/<date> --published --skip=this-doesnt-have-a-cover-image,shred-like-farrah,welcome-to-flavor-country,el-camino-tattoos-open-house,get-the-latest-from-spitfire
```

Add `--write` to the second once its list is right. The skipped posts are
Travis's examples; check with Tyler that none is wanted. Posts marked "has
Products" hold Sandbox ids: pick those Products again in production's admin after
Step 2. An uploaded video plays only if production uses the same Cloudinary
account. **Verify**: the command ends with "Copied" and the list shows four pages.

### Step 1: Release the code

With CI green on `master`, press "Sync fork" on `ElCaminoBoardShop/el-camino`.
**Verify**: the production deploy log shows the same commit as `master`. If the
build fails, the previous deploy stays up: fix it before going on. To go back after a
release, publish production's previous deploy in Netlify: it still reads
WordPress, which is left as it is.

### Step 2: Confirm the environment took

Load a product page on www. **Verify**: products are the real catalog, not
Sandbox test items. Log in at `/admin` with the new password.

### Step 3: Check the content

**Verify**: `/news`, every post and the four legal pages show the intended text,
and the home page has the right big card. Pick the Products again in the posts
Step 0 named.

### Step 4: Re-enter site settings

Hours, contact info, banner, social links, shop and sale visibility. **Verify**:
each admin screen shows the intended values and the public footer matches.

### Step 5: Blob smoke tests (closes plan 186)

An admin setting write then read; a back-in-stock signup appearing in the admin
list; a second load of a category page served from cache. **Verify**: record
each result in the 186 row.

### Step 6: Webhook reaches production

Change one variation's stock in Square. **Verify** in the production function
log: a `[Webhook/Square]` line for the inventory event and a `[CDN] Purged`
line; the product page shows the new stock within a minute. A 403 means the
signature key or URL host is wrong.

### Step 7: One real order, each fulfillment method

Buy the cheapest item with a real card, once for pickup and once for shipping.
**Verify** for each: Square shows the payment; the confirmation page renders the
order; the customer email arrives exactly once; the shop notification reaches
`TYLER_EMAIL`; the order appears on the matching admin screen. Open the
confirmation URL in a private window. **Verify**: the order is not shown. Refund
both orders in Square.

### Step 8: Keep-warm on production

`.github/workflows/keep-warm.yml` pings the **staging** address, hardcoded, and
is off on the fork. A sync does not make it cover production. It is also not
doing the job where it runs: scheduled every 2 minutes, GitHub actually starts
it every 3 to 10 hours, and its `curl ... || true` reports success even when a
request fails.

Decide after measuring a cold product filter on www. If warming is worth it,
prefer a Netlify scheduled function in the repository (it deploys with the site
and calls that site's own `URL`) over the GitHub job; write that as its own
plan. The staging job may stay.

### Step 9: Search

**Verify**: `https://www.elcaminoskateshop.com/robots.txt` and
`/sitemap-index.xml` load, and the sitemap lists real product URLs.

## STOP conditions

- Step 7 produces zero or two customer emails: do not open the shop; see plan
  212.
- Sandbox data still shows after Part A: the deploy did not pick up the
  variables; redeploy and recheck.
- The private-window check shows the order: production is not on current code.

## Done when

Every Part A line is confirmed and every Part B step has evidence recorded in
this plan's `plans/README.md` row.
