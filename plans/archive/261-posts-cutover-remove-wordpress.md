# Posts 4 of 4: Trial, switch, remove WordPress

> **Done 2027-01-02, in another order than written below.** Staging was switched
> and every post, tag and legal link checked (all 200). Travis then chose to
> remove the WordPress code at once, without the two-week hold and without
> waiting for Tyler's trial, because production can be filled before its release:
> its present code ignores the store. That copy is Step 0 of plan 210
> (`scripts/restore-content.mjs`). Tyler's trial on staging (Task 1) is still
> worth doing. The WordPress site itself is untouched.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Tasks 1 and 2 need people; do not start Task 3 until both are done.

**Goal:** Tyler publishes from the admin on the live site and the WordPress code is gone.

**Architecture:** Switch the setting from plan 258, let it hold, then delete the WordPress path and rename the post types.

**Tech Stack:** Astro 7, TypeScript.

**Spec:** `plans/257-post-editor-design.md`. **Requires:** plans 258–260; for production, a release (ADR 0002, plan 210).

## Global Constraints

- The WordPress site itself is left alone.
- Staging and production are separate: import and switch on each.
- Posts with Products on production wait for plan 210 (Sandbox ids do not survive).

## Review Focus

1. An old post URL or tag URL that 404s after the switch (Task 2).
2. An edit made in WordPress after the import and therefore missing (Task 2).
3. Something still importing `@/lib/wordpress` after removal (Task 3).

---

### Task 1: Tyler's trial on staging

- [ ] Import on staging (News setup), leave the source on WordPress.
- [ ] Tyler, on his own phone, unaided: a post with a title, a photo, an uploaded clip, a YouTube or Instagram link and a Product; preview; publish.
- [ ] Note every hesitation; fix what blocked him and repeat until he finishes unaided. **This is the gate.**

### Task 2: Switch

- [ ] Run the import again (adds only new posts) and check the problem list.
- [ ] Switch to Admin. Open every URL from the old sitemap for posts, tags and the four legal pages; all answer 200.
- [ ] Publish a small edit; the post page shows it at once, News within about 5 minutes. Record whether the tag purge reached the custom domain.
- [ ] Run `scripts/backup-content.mjs`.
- [ ] Hold two weeks. Switching back needs no deploy.

### Task 3: Remove WordPress

**Files:**
- Delete: `src/lib/wordpress/`, `src/components/wordpress/`, `src/lib/posts/importWordPress.ts` and its test, `src/pages/api/admin/{import-wordpress,news-source}.ts`, `src/pages/admin/content/{news-setup,wordpress-demo,sku-reference,event-reference}.astro`, `src/pages/admin/help/{wordpress,products}.astro`, `src/scripts/validate-wordpress-integration.js`
- Modify: `src/lib/content/source.ts`, `src/lib/admin/navigation.ts`, `src/lib/site-config.ts`, `src/lib/cache/blobCache.ts` (`wordpressCache`), `src/middleware.ts` (`*.wordpress.com`), `astro.config.mjs`, `netlify.toml`, `.env.example`, `src/pages/news/[slug].astro` (wp.com preconnects), `vitest.config.ts` (threshold comment), `e2e/`, `CLAUDE.md`, `GLOSSARY.md`, `package.json` (`node-html-parser`)
- Create: `src/lib/content/types.ts`

- [ ] **Step 1:** Before deleting the two reference pages, check nothing but WordPress embeds uses them: `grep -rn "sku-reference\|event-reference" src`.
- [ ] **Step 2:** Rename `WordPressPost` → `Article`, `WordPressPage` → `ArticlePage`, move them and the filter helpers to `src/lib/content/types.ts` with `doc` required; `source.ts` drops the switch.
- [ ] **Step 3:** Delete the files above and every now-dead reference. Image allowances for `wp.com` go only once `grep -rn "wordpress\|wp\.com" src netlify.toml astro.config.mjs` shows nothing else needing them.
- [ ] **Step 4:** `pnpm check && pnpm test:coverage && pnpm lint && pnpm build && pnpm test:e2e:stub`.
- [ ] **Step 5:** Commit `refactor!: remove the WordPress integration`.
