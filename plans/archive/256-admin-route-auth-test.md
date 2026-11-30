# Plan 256: Test that every admin API route checks the session

> **Executor instructions**: Done (2026-11-29). Kept as a record. No plan file was
> written first; the README row was the plan.

## Status

- **Priority**: P3
- **Effort**: XS
- **Risk**: LOW
- **Category**: security

## Outcome

`src/pages/api/admin/__tests__/auth-coverage.test.ts` reads each file in
`src/pages/api/admin/` and fails if a handler lacks `isAdminAuthenticated(` or does any
`await`ed work before it (mutation-checked by removing one route's check). It also fails
if a route does not call `recordActivity` (plan 253). `/api/crux-data` is the one
`/api` route used by admin pages with no check: it serves public Chrome UX Report data
through the site's own key, so it was left alone, but it is a call for someone to make.
