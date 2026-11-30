# Plan 253: Admin audit log and a Recent activity page

> **Executor instructions**: Done (2026-11-29). Kept as a record. No plan file was
> written first; the README row was the plan.

## Status

- **Priority**: P3
- **Effort**: M
- **Risk**: LOW
- **Category**: security

## Outcome

One Blobs store (`admin-activity`), one record per admin action: time, who, a machine
name, an order's short id when there is one, and one plain sentence. All 16 admin API
routes and login call `recordActivity` after they succeed; it never throws, so a log
failure cannot fail an action. Customer names, emails and addresses are not logged.
The log keeps the newest 500 records up to 90 days and prunes when listed. It shows
on **Today, Recent activity** (`/admin/activity`), and each settings page (hours,
banner, shop info, navigation links) says "Last changed <time> by <name>" through
`<LastChanged>`. Test `auth-coverage.test.ts` fails if a new admin route does not
record. Not logged: failed logins (the rate limit counts those), page views.
