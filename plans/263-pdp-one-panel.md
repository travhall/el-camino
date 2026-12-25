# Product Page "One Panel" Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild `/product/[id]` as concept F: stacked photos beside one continuous info panel, with the three popups and the size guide opening in place.

**Architecture:** Same SSR page, same data, same element ids wherever a controller reads them. New small modules for the photo stack and sticky column; `gallery.ts` stays for Quick view only.

**Tech Stack:** Astro 7, TypeScript, Tailwind v4, vitest, Playwright stub specs.

**Spec:** `docs/concepts/pdp/f.html` + `lite.js` (serve the `concepts` launch entry, open `/pdp/f.html?p=crew`).

## Global Constraints

- Branch `feat/pdp-one-panel` from `master`, in its own worktree. Task 1 step 1 copies this file to `plans/263-pdp-one-panel.md` (check the number is free) and adds its row to `plans/README.md`.
- Show only data the page shows today, including what its popups show. Invent nothing. Policy and checkout text is copied in full, not the mockup's shortened wording.
- No page-only `<script is:inline>`; page logic is a hoisted `<script>` (CSP, see CLAUDE.md).
- The page is CDN-cached: anything that depends on the current day or visitor runs in the browser.
- Keep `.product-info` (+ `data-brand`), `.attribute-button`, `#price-display`, `#original-price-display`, `#unit-display`, `#quantity-section`, `#quantity-stepper`, `#quantity-input`, `#remaining-count`, `#cart-quantity`, `#add-to-cart-button`, `#back-in-stock-section`, `#product-image-container`, `#product-image`, `#pdp-lightbox*`.
- Quick view must look and behave as it does now.
- Gap between blocks `gap-0.5` (2px); block fill `--surface-secondary`; dividers 1px; no boxes inside the panel.
- Done = `pnpm check`, `pnpm lint`, `pnpm test:coverage`, `pnpm test:e2e:stub` all pass, and the page is looked at on 1440x900 and 390x844, day and night.
- Phone (no bottom bar; tried and rejected, see `plans/archive/204-spike-mobile-purchase-path.md`): nothing fixed over the page. At 375x812 the size choices are on the first screen and `#add-to-cart-button` starts no lower than on `master` (874px on a pant with sizes, colors and quantity). Shorten the photo and tighten spacing above the sizes before anything else; desktop keeps F as drawn.
- No push or PR without Travis's say. `[preview]` in a commit message only if a Netlify deploy is wanted.

## Review Focus

1. A cached page viewed the next day must highlight the right day in the hours list (Task 3).
2. Return policy missing or empty in the content source: the row links to `/legal/return-policy`, never opens empty (Task 3).
3. Panel taller than the window (size guide and hours open): every control reachable by page scroll, no inner scrollbar (Task 2).
4. Switching to a color with fewer or more photos: no stale photos, badge stays on the first, zoom opens the clicked one (Task 1).
5. JavaScript off: photos visible, the three rows still open (Tasks 1, 3).

---

### Task 1: Stacked photos replace thumbnails and arrows

**Files:**
- Create: `src/lib/product/photoStack.ts`, `src/lib/product/__tests__/photoStack.test.ts`
- Modify: `src/pages/product/[id].astro` (image column, script, preload), `src/lib/product/pdpUI.ts` (`updateGalleryThumbnails`), `src/lib/product/pdpController.ts:95`, `src/lib/product/gallery.ts` and its test
- Test: `e2e/pdp-gallery.stub.spec.ts`, `e2e/pdp-variants.stub.spec.ts`, `e2e/stock-refresh.stub.spec.ts`

**Interfaces:**
- Produces: `renderPhotos(stack: HTMLElement, images: string[] | undefined, alt: string): void` rebuilds photos 2..n, leaves the first (hero, badge) alone, does nothing if the same URLs are already shown.
- Produces: `initPhotoStack(stack: HTMLElement): () => void` wires zoom for every photo (lightbox prev/next, arrow keys, backdrop close) and returns cleanup.
- Markup: `#photo-stack` holds `#product-image-container` first, then one `[data-photo]` per extra image, each with a `[data-zoom]` button.

- [ ] **Step 1:** Worktree, plan file, `pnpm install`, `pnpm test:run` passes before any change.
- [ ] **Step 2:** Unit tests: `renderPhotos` with 3 URLs adds 2 `[data-photo]`; with 1 or `undefined` leaves 0; same URLs twice keeps the same nodes; `initPhotoStack` click on the third `[data-zoom]` shows counter `3 / 3`; after `renderPhotos` with fewer images the counter follows. Run, expect FAIL.
- [ ] **Step 3:** Implement `photoStack.ts`. Images through `toNetlifyImageCDN(url, 1200)`, extras `loading="lazy"`, alt `"{alt}, image {n} of {m}"`. Run, expect PASS.
- [ ] **Step 4:** Page: server-render the whole stack; squares from `md` up, `aspect-4/3` below it; hero and preload at width 1200, `sizes="(max-width: 768px) 100vw, 58vw"`. Below `md` the stack is a horizontal `snap-x snap-mandatory` row, photos 100% wide (88% when more than one). Remove `#gallery-thumbnails`, `#gallery-prev`, `#gallery-next`, `#gallery-zoom`.
- [ ] **Step 5:** `pdpUI.updateGalleryThumbnails` becomes `updatePhotoStack(images?: string[]): void` calling `renderPhotos`. In `gallery.ts` delete `PDP_GALLERY` and the zoom branch, make `config` required; move zoom tests to `photoStack.test.ts`.
- [ ] **Step 6:** Update the three specs: thumbnail and arrow tests become "shows every image of the variant", "follows the color", "zoom opens the clicked photo", "stock refresh does not rebuild the photos". Quick view gallery spec unchanged and passing.
- [ ] **Step 7:** Commit `feat(pdp): stack product photos`.

### Task 2: One panel, light chips, sticky column

**Files:**
- Create: `src/lib/product/stickyColumn.ts`, `src/lib/product/__tests__/stickyColumn.test.ts`
- Modify: `src/pages/product/[id].astro`, `src/lib/product/pdpUI.ts` (`attributeChipClass`, `ATTRIBUTE_VALUE_SPAN_CLASS`), `src/components/BackInStock.astro`
- Test: `e2e/pdp-a11y.stub.spec.ts`, `src/__tests__/soldOutBadge.test.ts` (unchanged)

**Interfaces:**
- Produces: `stickColumn(el: HTMLElement, headerHeight: () => number): () => void` sets `el.style.top` to `min(headerHeight(), innerHeight - el.offsetHeight)` px at `md` and up, updates on resize and size change, returns cleanup.

- [ ] **Step 1:** Unit tests: window 900, header 64, element 700 gives `64px`; element 1100 gives `-200px`; below `md` gives no `top`; cleanup stops updates. Run, expect FAIL.
- [ ] **Step 2:** Implement. Run, expect PASS. Wire in the page script with `header.offsetHeight`, clean up on `astro:after-swap`.
- [ ] **Step 3:** Layout: `md:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] gap-0.5`, edge to edge; panel `bg-(--surface-secondary)`, content max 600px, padding `clamp(20px, 3vw, 48px)`. Order: breadcrumbs, brand + title, price, shipping line, options, quantity + Add to Cart, "N available", back-in-stock, description, before you buy. Back link stays on phones.
- [ ] **Step 4:** Chips: only the `withMarker` branch of `attributeChipClass` changes (transparent, faint 1px border; selected: emphasis border + `--surface-tertiary`; unavailable: dashed + line-through). QuickView's branch keeps today's classes; assert that in the `pdpUI` unit test. Back-in-stock loses its bordered box.
- [ ] **Step 5:** e2e: at 375x812 the first size chip is in view on load and `#add-to-cart-button` is no lower than on `master`; at 1440x900 `#add-to-cart-button` is in view on load; with a 600px-tall window, scrolling reaches it and the panel has no inner scroll.
- [ ] **Step 6:** Commit `feat(pdp): one info panel beside the photos`.

### Task 3: "Before you buy" opens in place

**Files:**
- Create: `src/components/BeforeYouBuy.astro`, `src/components/__tests__/BeforeYouBuy.test.ts`, `src/lib/product/markToday.ts` + test
- Modify: `src/pages/product/[id].astro` (remove three triggers and `setupPolicyTriggers`), `src/lib/product/pdpEvents.ts` (drop `local-pickup-trigger`, keep `location-hours-link`), `src/scripts/modal-client.ts` and `src/lib/events.ts` (delete the secure-checkout modal)
- Test: `e2e/pdp-a11y.stub.spec.ts`

**Interfaces:**
- Produces: three `<details>` with summaries "All sales final", "Local pickup available", "Secure checkout"; hours items carry `data-day="Monday"`.
- Produces: `markToday(root: ParentNode, now?: Date): void` marks the matching `data-day`.

- [ ] **Step 1:** Component tests: full return-policy body renders (same `stripUnsafeHtml` path as `src/pages/legal/[slug].astro`); with no `return-policy` page the row holds a link to `/legal/return-policy`; pickup row has address (map link), phone, email, seven days, social links; checkout row has the headings and sentences of `showSecureCheckoutModal`, word for word. `markToday` with a Friday date marks only Friday. Run, expect FAIL.
- [ ] **Step 2:** Implement with `getLegalPages`, `getContactInfo`, `getShopHours`, `getSocialLinks`. Run, expect PASS.
- [ ] **Step 3:** Replace the `#easy-returns-trigger` e2e tests: each row opens, no dialog appears, today is marked.
- [ ] **Step 4:** Commit `feat(pdp): show policies and pickup details in place`.

### Task 4: Size Guide in place

**Files:**
- Create: `src/lib/product/sizeGuide.ts`
- Modify: `src/components/SizeGuide.astro`
- Delete: `src/scripts/size-guide-client.ts` and its test

**Interfaces:**
- Produces: `SIZE_GUIDES: Record<'tops' | 'bottoms', { title: string; headers: string[]; rows: string[][] }>`, values moved verbatim.

- [ ] **Step 1:** Component test: "Size Guide" is a button with `aria-expanded="false"` controlling a hidden table; bottoms headers are `Waist, Waist (actual), Hip, Inseam`; note reads "Measurements are approximate. When between sizes, we recommend sizing up." Run, expect FAIL.
- [ ] **Step 2:** Implement: button in the size label row, table under the chips, hoisted script toggles. No selected-row highlight. Run, expect PASS.
- [ ] **Step 3:** e2e: the guide opens and closes on the page, no dialog; works after a soft navigation.
- [ ] **Step 4:** Commit `feat(pdp): open the size guide in place`.

### Task 5: Rail headings, wrap-up

**Files:**
- Modify: `src/components/RelatedProducts.astro`, `src/components/RecentlyViewed.astro`, `CLAUDE.md`, `plans/README.md`
- Test: `e2e/related-products.stub.spec.ts`

- [ ] **Step 1:** Remove the "From the Catalog" kicker (and the same label over Recently viewed, if it has one); headings and links otherwise unchanged.
- [ ] **Step 2:** Run the full "Done" list from Global Constraints. Compare both viewports with `f.html`.
- [ ] **Step 3:** Commit `feat(pdp): plain rail headings`.
