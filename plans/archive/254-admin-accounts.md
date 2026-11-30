# Plan 254: One admin password per person, named in the session

> **Executor instructions**: Done (2026-11-29). Kept as a record. No plan file was
> written first; the README row was the plan.

## Status

- **Priority**: P3
- **Effort**: M
- **Risk**: MED
- **Category**: security

## Outcome

`ADMIN_ACCOUNTS` is a JSON object of name to password (`src/lib/admin/accounts.ts`).
The login form is unchanged: the password says who is signing in, so passwords must
differ (a duplicate is ignored and logged). The shared `ADMIN_PASSWORD` still works
and signs in as "Admin", and tokens issued before this change are read as "Admin", so
nobody is signed out when it deploys. Named tokens are `<name>.<iat>.<exp>.<hmac>`,
keyed from that account's own password: changing or removing one person's password
signs out only that person (tested, as is a name edited into someone else's token).
**To use it**: set `ADMIN_ACCOUNTS` on Netlify (staging first), then remove
`ADMIN_PASSWORD` once everyone has their own. Passwords are plain in the environment,
as `ADMIN_PASSWORD` always was. Not done: a "who am I" label in the header, per-person
permissions, password reset (change the environment variable).
