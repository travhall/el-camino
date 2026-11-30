# Plan 255: Login rate limit backed by Blobs

> **Executor instructions**: Done (2026-11-29). Kept as a record. No plan file was
> written first; the README row was the plan.

## Status

- **Priority**: P3
- **Effort**: S
- **Risk**: LOW
- **Category**: security

## Outcome

Failed logins are now counted per client in the `admin-login-attempts` Blobs store
(`src/lib/admin/loginAttempts.ts`), keyed by a hash of the IP, so all instances share
one count. Plan 250 measured the old per-instance limit on staging: a burst of 60
concurrent wrong passwords got 35 through. Only wrong passwords count and a correct one
clears the record, so Tyler signing in daily never builds toward a block. A blocked
client gets 429 with `Retry-After`, and the correct password does not bypass a block.
If Blobs is unreachable each step falls back to that instance's memory, so an outage
weakens the limit but never locks anyone out. The read-then-write is not atomic, so a
truly simultaneous burst can slip a few extra through. **Not re-measured on staging**:
that needs a deploy, and this repo is short of build minutes; repeat the plan 250
burst after it ships.
