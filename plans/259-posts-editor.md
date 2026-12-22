# Posts 2 of 4: The editor

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tyler writes, previews and publishes posts on his phone, with photos, embeds, events and Products that open Quick View.

**Architecture:** Admin pages under `/admin/content/posts`, flat JSON routes under `/api/admin/`, and a bundled client editor in `src/scripts/postEditor/` whose Tiptap schema mirrors the block types of plan 258.

**Tech Stack:** Astro 7, Tiptap (`@tiptap/core`, `@tiptap/starter-kit`, `@tiptap/pm`), Vitest, Playwright stub config. Check Tiptap APIs against current docs (Context7) before writing editor code.

**Spec:** `plans/257-post-editor-design.md`. **Requires:** plan 258.

## Global Constraints

- No editor code on public pages. Bundled scripts only, no inline script.
- Autosave, upload and product search never call `recordActivity`; publish, discard, unpublish, trash, restore and version restore do.
- Upload body under 4.5 MB. Photos about 2000 px on the long side.
- `img-src` has no `blob:`: no object-URL previews.
- Touch targets at least 44 px; every button has a text label or accessible name; toolbar toggles set `aria-pressed`.
- Admin kit (`src/components/admin/`) and `data-confirm`; a spec reaching a `data-confirm` form waits for `load` first.
- Draft saves are conditional; nothing is discarded silently.
- Before the editor ships, verify on a Netlify deploy preview that the etag from `getWithMetadata` is accepted by `onlyIfMatch`.

## Review Focus

1. Save fails (offline, 401 after 7 days, 500): text survives a reload (Task 2).
2. Same post open on phone and laptop: second save is refused with a choice (Tasks 1, 2).
3. Square unreachable while rendering: no Product flagged missing (Task 6).
4. Typing continues while a save is in flight: the later text is saved (Task 2).
5. Huge or unreadable photo (HEIC that will not decode): clear message, post intact (Task 5).

---

### Task 1: Post actions API

**Files:**
- Create: `src/pages/api/admin/{post-create,post-save,post-publish,post-discard,post-unpublish,post-trash,post-restore,post-version-restore}.ts`, `src/lib/posts/publish.ts`
- Modify: `src/lib/posts/store.ts`, `src/pages/api/admin/__tests__/auth-coverage.test.ts`
- Test: `src/pages/api/admin/__tests__/posts.test.ts`, extend `store.test.ts`

**Interfaces — Produces:**

```ts
// store.ts additions; all conditional, all rebuild the index when public content changes
export function unpublishPost(id: string, etag: string): Promise<SaveResult>;
export function trashPost(id: string, etag: string): Promise<SaveResult>;   // unpublishes too
export function restorePost(id: string, etag: string): Promise<SaveResult>; // back as draft
export function discardDraft(id: string, etag: string): Promise<SaveResult>; // draft = published
export function listVersions(id: string): Promise<{ at: string; title: string }[]>;
export function restoreVersion(id: string, at: string, etag: string): Promise<SaveResult>; // into draft
export function purgeOldTrash(now?: Date): Promise<number>; // older than 30 days; never kind 'page'
type SaveResult = { ok: true; etag: string } | { ok: false; reason: 'conflict' | 'missing' };
// publish.ts
export function publishProblems(c: PostContent): { blocking: string[]; warnings: string[] };
```

Notes: `publishPost` returns `indexed`; retry `rebuildIndex()` when it is false. `unpublishPost` and `trashPost` call `rebuildIndex()`. Unpublish keeps `slug` and `publishedAt` (the importer depends on it). A draft save must not change a post's public modified date (`savePost` sets `updatedAt`, which the index publishes). Purging old trash must not let a later import bring a `wp-` post back.

Protocol: `post-save` takes JSON `{ id, etag, content }`; `200 {ok:true, etag}`, `409 {ok:false, reason:'conflict'}`, `422 {ok:false, message}`, `401` via `unauthenticatedResult`. `post-create` takes `{ content? }` and returns `{ ok, id, etag }`. The others take a form with `id`, `etag` and use `actionResult`.

- [ ] **Step 1:** Failing tests: each route 401s signed out; `post-save` 409s on a stale etag and 422s on a `javascript:` link without writing; `post-publish` 422s on a missing title ("Add a title") or empty body ("Write something first"), lists "No cover photo" only as a warning, calls `recordActivity` with the title and no names, and `purgePosts()`; `post-trash` refuses `kind: 'page'`; restore returns a draft, not published; `post-discard` sets the draft back to the published content; `post-create` sets `author` to the account name, or "El Camino" for the shared "Admin" account.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** Implement. In `auth-coverage.test.ts` replace the activity loop's list with `routes.filter(r => !NO_ACTIVITY.includes(r))` where `const NO_ACTIVITY = ['post-create.ts','post-save.ts','media-upload.ts','product-search.ts'];` and assert each exempt name that exists has no `recordActivity(`.
- [ ] **Step 4:** PASS. Commit `feat(posts): admin post actions`.

### Task 2: Autosave

**Files:** Create `src/scripts/postEditor/autosave.ts`; Test `src/scripts/postEditor/__tests__/autosave.test.ts` (fake timers).

**Interfaces — Produces:**

```ts
export type SaveState = 'saved' | 'saving' | 'offline' | 'signed-out' | 'conflict' | 'error';
export function createAutosave(opts: {
  id: string; etag: string; delayMs?: number; // 1500
  send: (body: { id: string; etag: string; content: PostContent }) => Promise<Response>;
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  onState: (s: SaveState) => void;
}): {
  change(content: PostContent): void;
  flush(): Promise<void>;
  recovered(): PostContent | null; // device copy the server never confirmed
  discardRecovered(): void;
  etag(): string;
};
```

Device copy key `post-draft:<id>`, value `{ content, at }`.

- [ ] **Step 1:** Failing tests: `change` writes storage at once and sends after 1500 ms; rapid changes send once, with the last content; a change during a send triggers one more send carrying the new etag; storage is removed only after a 200 for the latest content; 401 → `signed-out`, 409 → `conflict` (no further sends), thrown fetch → `offline` and retry on next `change` or `flush`; `recovered()` returns an unconfirmed copy after re-creation.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS. Commit `feat(posts): autosave that keeps a device copy`.

### Task 3: List, editor and preview pages

**Files:**
- Create: `src/pages/admin/content/posts/index.astro`, `posts/[id].astro`, `posts/preview/[id].astro`, `src/scripts/postEditor/{index,extensions,toolbar,toDoc}.ts`
- Modify: `src/lib/admin/navigation.ts` (Content → "Posts", first), `src/pages/admin/index.astro` ("New post" button), `package.json`
- Test: `e2e/posts.stub.spec.ts`, `src/scripts/postEditor/__tests__/toDoc.test.ts`

**Interfaces — Consumes:** `createAutosave`, `parsePostContent`, plan 258's `PostBody`. **Produces:** `createEditor(el: HTMLElement, doc: PostDoc, onChange: (doc: PostDoc) => void): Editor`; `toDoc(json: unknown): PostDoc` (Tiptap JSON to our blocks); node names exactly `photo`, `embed`, `video`, `products` with the attrs of `Block`.

- [ ] **Step 1:** Failing test for `toDoc` (drops Tiptap's extra attrs so `parsePostContent` accepts the result). Failing e2e at viewport 390×844, signed in as in `admin.stub.spec.ts`: New post → type title and body → "Saved" appears → reload keeps text → Publish → confirm (`#admin-confirm-ok`) → success panel has "View post" → that URL shows title and body (set the news source to `admin` in the spec and restore it; the switch is refused unless the stub store already holds one published post and all four legal pages, so seed them first). The spec trashes what it creates (Blobs persists between runs).
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** List page: rows with title, status (`Published`, `Draft`, `Published · unpublished changes`), date; "New post"; the four legal pages; a Trash section with Restore. Calls `purgeOldTrash()` on load.
- [ ] **Step 4:** Editor page, in this order: back link, save state, Preview, Publish; title; body; `<details>` "Post settings" (cover, section, event, feature on home page, tags with a `<datalist>` of existing ones, summary); Versions, Unpublish, Delete. Toolbar sticks above the on-screen keyboard (`visualViewport` offset). StarterKit with heading levels 2 and 3 and `code`, `codeBlock`, `strike`, `underline` off, so the only marks enabled are bold, italic and link; link protocols as in plan 258. Photo nodes default `alt` and `caption` to `''`. `autosave.flush()` on `visibilitychange` hidden and `pagehide`. State messages: "Saved ✓", "Saving…", "No connection. Kept on this phone.", "Signed out. Sign in, then come back." (link opens in a new tab), and on conflict two buttons "Open the newer one" / "Keep mine as a copy" (`post-create` with current content). A recovered copy offers "Restore unsaved text" / "Discard". Legal pages hide the post settings and Delete. Unpublish, Delete and Discard changes use `data-confirm`.
- [ ] **Step 5:** Publish: await `autosave.flush()` and submit `autosave.etag()`; blocking problems shown inline; otherwise `data-confirm` listing warnings, then redirect to `?published=1`, which renders the success panel: "Published ✓", View post, Share (`navigator.share`, hidden if absent), Copy link, "The News page and home page catch up within a few minutes." A published post shows "Publish changes" / "Discard changes". While the news source is `wordpress`, a banner says "Publishing is not live yet."
- [ ] **Step 6:** Preview page: auth as other admin pages, renders the draft with the public `Layout` and the same components as `/news/[slug]`, `Cache-Control: private, no-store`, a "Back to editing" bar. `toWordPressPost` takes an `IndexEntry`, so export a way to build one from a draft (`indexEntries` in `store.ts` is private).
- [ ] **Step 7:** `pnpm test:run && pnpm test:e2e:stub`; `navigation.test.ts` passes. Commit `feat(posts): write, preview and publish posts`.

### Task 4: Pasting links makes embeds

**Files:** Modify `extensions.ts`, `toolbar.ts`, `posts/[id].astro`; extend `e2e/posts.stub.spec.ts`.

- [ ] **Step 1:** Failing e2e: paste `https://youtu.be/dQw4w9WgXcQ?si=x` on an empty line → an embed card labelled "YouTube"; same link pasted over selected text → a link; after publish, the post has an iframe with `src="https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"`.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** `handlePaste` calls `parseEmbedUrl`; a "+ Video" menu item "Paste a link" uses the same function and says "That link can't be embedded. YouTube, Vimeo, Instagram and TikTok work." The editor shows a labelled card with a thumbnail only for YouTube, not a live iframe.
- [ ] **Step 4:** PASS. Commit `feat(posts): paste a link to embed it`.

### Task 5: Photos

**Files:** Create `src/scripts/postEditor/photos.ts`, `src/pages/api/admin/media-upload.ts`; Modify editor page; Test `__tests__/photos.test.ts`, extend `posts.test.ts`.

**Interfaces — Consumes:** `saveImage`. **Produces:** `fitWithin(w: number, h: number, max = 2000): { width: number; height: number }`; `resizePhoto(file: File): Promise<{ blob: Blob; width: number; height: number }>`; `media-upload` takes multipart `file`, answers `200 {ok:true, mediaId}`, `413` over 4.5 MB, `415` for a non-image.

- [ ] **Step 1:** Failing tests: `fitWithin(4000,3000)` → `2000×1500`, small images unchanged; route 415s an SVG and 413s 5 MB.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** `resizePhoto`: `createImageBitmap` → canvas → JPEG quality 0.85, stepping down to 0.6 while over 4 MB. Toolbar "+ Photo" (`accept="image/*" multiple`) and the cover picker use it; each shows a placeholder with progress, then `/media/<id>`; failure keeps a "Try again" placeholder that is never saved into the doc; decode failure says "That photo couldn't be read. Try a JPEG or take a screenshot of it." Alt text and caption fields under each photo.
- [ ] **Step 4:** PASS. Commit `feat(posts): add photos from the phone`.

### Task 6: Products and Quick View

**Files:**
- Create: `src/lib/posts/productSearch.ts`, `src/pages/api/admin/product-search.ts`, `src/scripts/postEditor/productPicker.ts`, `src/components/posts/PostProducts.astro`
- Modify: `src/components/posts/PostBlocks.astro`, `src/layouts/Layout.astro`, `src/components/QuickView.astro`, list and editor pages
- Test: `src/lib/posts/__tests__/productSearch.test.ts`, `e2e/posts.stub.spec.ts`

**Interfaces — Produces:** `searchProducts(products: Product[], q: string): { id: string; name: string; price: number; image: string }[]` (case-insensitive over title and brand, at most 20; empty `q` gives the first 20). Route also returns `soldOut` per hit using `getProductStockStatus`. `missingProductIds(doc: PostDoc, products: Product[]): string[]` returns `[]` when `products` is empty.

- [ ] **Step 1:** Failing unit tests for both functions, including the empty-catalog case. Failing e2e at 390×844 with the stub catalog: add a Product by name → publish → the post shows the card and a visible "Quick view" button → tapping it shows `#quick-view-product` → choose a variation → "Add to Cart" → success notification.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** Picker is a native `<dialog>`: search field, photo, name, price, "Sold out", multi-select, "Add". A missing Product's chip opens it with the stored name filled in.
- [ ] **Step 4:** `PostProducts`: `fetchProducts()` in try/catch (on failure render nothing); match by `product.id`; render each with `ProductCard` plus, **outside** the card's `<a>`, `<button type="button" class="post-quick-view" data-product-id data-variation-id>Quick view</button>` visible at all widths; one card alone is max width 24rem, several a 2/3-column grid. One delegated `click` listener in a hoisted script calls `window.openQuickView`.
- [ ] **Step 5:** `Layout.astro`: move `<QuickView />` out of the `hidden lg:block` div (leave `MiniCart` inside) and update the comment. `QuickView.astro`: `h-screen` → `h-dvh`. Shop cards are unchanged (their button stays desktop-only).
- [ ] **Step 6:** At 390×844 check by eye: panel fits, "Add to Cart" reachable, close button works, cart badge updates, page scroll restores. `pnpm test:e2e:stub` (all Quick View specs still pass). Commit `feat(posts): embed Products with Quick View on every screen`.

### Task 7: Events

**Files:**
- Create: `src/components/posts/PostEvent.astro`, `src/lib/posts/eventDate.ts`, `src/scripts/postEditor/eventForm.ts`
- Modify: `src/lib/posts/{types,validate,text}.ts`, `src/components/posts/PostBlocks.astro`, `src/scripts/postEditor/{extensions,toolbar,toDoc}.ts`, `posts/[id].astro`
- Test: extend `validate.test.ts`, `text.test.ts`, `__tests__/eventDate.test.ts`, `e2e/posts.stub.spec.ts`

**Interfaces — Produces:**

```ts
// types.ts, added to Block
| { type: 'event'; attrs: {
    name: string; date: string /* YYYY-MM-DD */; start: string; end: string /* HH:MM or '' */;
    location: string; description: string; url: string; registrationRequired: boolean;
    photo: Cover | null } }
// eventDate.ts
export function formatEventDate(date: string): string; // "Saturday, January 9, 2027", no time zone shift
export function formatEventTime(start: string, end: string): string; // "2:00 PM – 6:00 PM", "2:00 PM", ""
export function hasPassed(date: string, now?: Date): boolean; // after that day in America/Chicago
```

Limits: `name` 1..200; `date` a real calendar date; `end` only with `start`; `location` <= 200; `description` <= 1000; `url` '' or `isHref`; `photo` null or a `Cover`.

- [ ] **Step 1:** Failing tests: the validator rejects an empty name, `2027-02-30`, `25:00`, an end without a start and a `javascript:` link; `docText` includes name and description; `hasPassed` is false on the event's own evening in Chicago; a body with only an event is not "Write something first". Failing e2e at 390x844: "+ Event" → fill name and date → card in the editor → reopen and change the location → publish → the post shows the card, the sign-up link and `application/ld+json` with `310 Water Street` when the location is the shop.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** Form is a native `<dialog>`; photo goes through `resizePhoto` and `media-upload`. Inserting ticks the post's "Event" box. `PostEvent` renders name, date, time, location, description, "Registration required", "Sign up" (hidden once passed, with "This event has passed"), photo via `PostPhoto`, and JSON-LD with `safeJsonForScript`, address from `site-config.ts` only when the location is the default.
- [ ] **Step 4:** PASS. Commit `feat(posts): add events to a post`.

### Task 8: Backup script and help

**Files:** Create `scripts/backup-content.mjs`; Modify `CLAUDE.md`, `README.md`, `.gitignore`.

- [ ] **Step 1:** Script uses `getStore({ name, siteID: process.env.NETLIFY_SITE_ID, token: process.env.NETLIFY_AUTH_TOKEN })` to write every key of `posts` and `media` into `backups/<date>/` (add `backups/` to `.gitignore`); exits non-zero naming the missing variable.
- [ ] **Step 2:** Run against staging; the folder holds one JSON per post.
- [ ] **Step 3:** CLAUDE.md gotcha: content source setting, block types live in `src/lib/posts/types.ts`, the activity exemption list, run the backup before bulk changes.
- [ ] **Step 4:** Commit `chore(posts): content backup and notes`.
