# Plan 250: **Spike**: who changed what in admin, and how login holds up

> **Executor instructions**: Done (2026-11-29). Kept as a record. Nothing was
> built; the recommendations are indexed as plans 253-256.

## Status

- **Priority**: P3
- **Effort**: S
- **Risk**: LOW
- **Depends on**: —
- **Category**: security
- **Planned at**: commit `aece013`, 2026-11-29

## Why this matters

Admin changes what customers see (hours, banner, contact, nav links) and emails
customers, yet nothing records who did it or when. There is one shared password.
If Tyler and Travis both use admin, or a setting is wrong, nobody can tell what
happened. Login protection and session behavior are also thinner than they look.
This is a spike because the right size of answer (a log line, or real accounts)
depends on how many people use admin.

## Current facts (verified 2026-11-29)

- One password in `ADMIN_PASSWORD`; the session token is a signed
  `<iat>.<exp>.<hmac>` with a 7-day fixed lifetime (`src/lib/admin/auth.ts`),
  no refresh, no server-side session list. Changing the password signs everyone
  out (a feature).
- Login rate limit: 8 attempts per 15 minutes per IP, in memory per function
  instance (`admin-auth.ts`, comment "Per-instance only"). On serverless that
  gives an attacker many instances' worth of attempts.
- Every admin API route checks the session and, for non-GET, the Origin or
  Referer. Verified: all 15 routes in `src/pages/api/admin/` call
  `isAdminAuthenticated`.
- Settings stores (hours, banner, contact, social, nav, shop status) hold the
  current value only: no history, no "last changed", no author.
- Success banners are driven by URL query parameters, so `?shipped=1` shows a
  success message without anything having happened. Harmless text, but misleading.

## Questions to answer

1. **Audit log.** A short append-only log in Blobs (time, action, target, summary;
   no personal data beyond what the order already holds) shown on a "Recent
   activity" page, and a "Last changed <time>" line on each settings page. Cost,
   retention and where it hooks in (one wrapper in `src/lib/admin/auth.ts` or per
   route)?
2. **Identity.** Is a second password (one per person, named in the log) enough,
   or is a real login provider warranted for two or three users? Recommend, with
   the cost of each.
3. **Rate limit.** Is a Blobs-backed counter worth it, or is a long, random
   password sufficient? Measure: how many instances does a burst of 50 login
   attempts reach on the staging site?
4. **Session.** Should the session slide (stay signed in while used) or stay a
   fixed 7 days? What would Tyler prefer?
5. **Flash messages.** Replace query-param banners with a one-time flash cookie
   so a pasted URL cannot show a fake success. Worth it, or leave as is?

## Steps

1. Ask Travis how many people use admin and who (answer recorded here).
2. Run the Q3 measurement against staging with a throwaway wrong password; do
   not use real credentials and do not test production.
3. Answer each question in two or three sentences with evidence.
4. Index each recommended item as a README row (TODO).

## STOP conditions

- The measurement would lock Tyler out of staging: stop and use a different IP.

## Done when

Each question has a recommendation, and what is worth doing is indexed as plans.

## Findings (2026-11-29)

**Who uses admin** (Travis): Tyler, Travis and others, so three or more people.

1. **Audit log.** Worth doing. Every settings store already lives in Netlify
   Blobs (`getStore`, strong consistency), so a log is one more store: one record
   per action, key `<ISO time>-<random>`, holding time, who, action, target and a
   one-line summary (no more personal data than the order already shows). It is
   about one extra write per admin action. Hook per route, through one helper
   (`recordActivity`), because the route is the only place that knows what
   changed; a wrapper in `auth.ts` sees only a boolean. Retention: keep 90 days or
   the latest 500, pruned on write. Shown as a "Recent activity" page and a "Last
   changed <time> by <name>" line on each settings page. The line needs the
   author, so it depends on Q2.
2. **Identity.** One password per person, named in the log, is enough for three
   or four people; a login provider is not warranted unless staff come and go
   often or need password reset or two-step sign-in. Shape: a name-to-password
   map in the environment (stored hashed), the session token carries the name
   (`<name>.<iat>.<exp>.<hmac>`), and the HMAC key is salted per person so
   changing one password signs out only that person. Cost: small, but it changes
   the login form, the token format and every `isAdminAuthenticated` call that
   wants the name, so it needs its own plan with a migration step (the shared
   password keeps working until the accounts are set).
3. **Rate limit.** Measured on staging (throwaway wrong passwords, staging only,
   from one IP): 50 sequential attempts were answered 302 for the first 8, then
   429 for the other 42, so one instance counted them all. A second burst of 60
   concurrent attempts, straight after, got 35 answers of 302 and 25 of 429: the
   burst reached about five instances (35 / 8, rounded up), each with its own
   count. So the real limit is roughly 8 times the number of warm instances, not
   8. A Blobs counter (key from a hash of the IP, strong consistency) makes it
   one limit; the read-then-write race lets a few extra through under a
   concurrent burst, which is still far tighter. Recommend it. A long random
   password remains the real defence either way.
4. **Session.** Keep the fixed 7 days. Sliding means setting a new cookie on every
   request for a benefit nobody has asked for; if Tyler finds weekly sign-in
   annoying, re-issue only when more than half the lifetime is spent. Tyler's
   preference: unknown, ask.
5. **Flash messages.** Leave as is. A pasted `?shipped=1` shows only a line of text
   to someone who is already signed in, changes nothing, and plan 245 already
   clears the parameter after it shows. A cookie would add moving parts for no
   gain.

Also found: the plan said 15 routes, there are 16 in `src/pages/api/admin/`, and
all 16 call `isAdminAuthenticated`. The middleware only guards `/admin/*` pages,
not `/api/admin/*`, so each route's own check is the only guard, and no test
enforces it: a new route that forgets it would be open.

## Recommendations

- 253 audit log and Recent activity page (after 254 for names, but useful without).
- 254 one password per person.
- 255 Blobs-backed login rate limit.
- 256 test that every admin API route checks the session.
- Leave: sliding sessions, flash cookies.
