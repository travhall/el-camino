# 0002: Keep Tyler's fork; syncing it is the release

- **Status**: Accepted (2026-12-30). Supersedes 0001.
- **Deciders**: Travis Hall

## Context

0001 planned to move the repository into the client's GitHub organization and
build both sites from it. `ElCaminoBoardShop` turned out to be a personal
account, where a collaborator cannot administer a repository. The fork has no
commits of its own, so bringing it up to date is a clean fast-forward.

Travis also wants the developer's Netlify site kept separate from
`www.elcaminoskateshop.com`, and the live site left as it was for now so Tyler
can compare it with the redesign on staging and agree the changes.

## Decision

1. Development stays in `travhall/el-camino`. Staging builds its `master`.
2. Production keeps building from the fork `ElCaminoBoardShop/el-camino` on
   Tyler's Netlify account.
3. **Releasing is "Sync fork" on the fork**, done on purpose, after CI is green
   on `master`. Nothing syncs it automatically.
4. Nothing is committed directly to the fork, so that a sync stays a
   fast-forward.
5. Each site stays self-contained: its own environment variables, Square
   webhook, and Netlify Blobs data.

## Consequences

- Production falls behind between releases. That is intended, but nothing shows
  by how much except GitHub's "behind" count on the fork.
- Posts, photos and admin settings do not travel with a sync; they live in each
  site's Blobs store.
- Scheduled GitHub workflows are off on a fork until enabled, and are switched
  off again after a long quiet spell, so production must not depend on one.
- The client owns a copy of the code, current as of the last release.
