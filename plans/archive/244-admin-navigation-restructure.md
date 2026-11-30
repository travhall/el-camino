# Plan 244: Restructure admin navigation around Tyler's jobs

> **Executor instructions**: Done (2026-11-29). Kept as a record.

## Status

- **Priority**: P1
- **Effort**: M
- **Risk**: LOW-MED
- **Depends on**: 239 (soft)
- **Category**: direction
- **Planned at**: commit `aece013`, 2026-11-29
- **Outcome**: Done; the README row has the details

## Why this matters

The admin nav is the public site's nav pattern: seven hover mega-menus. About
half of it is developer tooling (Style Guide, WordPress Demo, Event Reference,
five Performance pages). The jobs Tyler does daily are split across sections:
shop open/closed is under "Notifications" while hours are under "Settings" (the
hours page carries a link to bridge them). On a phone the menu uses the public
site's `text-4xl sm:text-5xl` display type and slide-in animations.

## Current state

- `src/components/admin/AdminNav.astro` (773 lines): `adminSections` array;
  active state is a seven-branch `startsWith` chain (lines 183-198); hover and
  focus-within dropdowns; a controller class for mobile; `aria-haspopup="menu"`
  on plain links without menu roles.
- `OrdersSubNav.astro` is a second, simpler pattern (tab links, `aria-current`).
- `AdminLayout.astro`: `<h1 class="text-4xl ...">` plus a large description on
  every page; no distinct `<title>` for Shipping, Pick Ups and Archive (all
  "Orders").
- `AdminFooter.astro` shows "all rights reserved" copyright.

## Decisions (Step 1, answered 2026-11-29)

1. SKU Reference and Event Generator: used by WordPress authors including Tyler, so they stay visible as a **Content** section.
2. Performance: Tyler does look at it, so it is a visible top-level section, not under Dev tools (the STOP condition below, applied up front).
3. Device: both phone and desktop, so the mobile menu and the desktop bar had equal weight.

The questions as asked:

Ask Travis (and, through him, Tyler) and record the answers at the top of this
plan:

1. Who uses **SKU Reference** and **Event Generator**? If WordPress authors
   (including Tyler) do, they stay visible under "Content tools". If only
   developers, they go under "Dev tools".
2. Is **Performance** something Tyler looks at? Default assumption: no.
3. Does Tyler use admin mostly on a phone at the counter, or at a desk?

## Target structure

Top level, four items plus one quiet link:

- **Today** (`/admin`)
- **Orders**: To ship, Pick ups, Completed, (Email issues, plan 242)
- **Storefront**: Hours and status, Announcement banner, Navigation links, Shop info
  (contact, social). Until plan 248 moves the pages, link to their current URLs.
- **Help**
- **Dev tools** (right-aligned, quiet): Performance (5 pages), WordPress demo,
  Style guide, and per Step 1 the content tools.

## Steps

### Step 1: Record the decisions above

**Verify**: answers written into this file.

### Step 2: Make navigation data

Create `src/lib/admin/navigation.ts` exporting the section tree and
`activeSection(pathname)` / `activeItem(pathname)` (longest matching prefix, with
an explicit rule for `/admin` so it does not match everything). Unit test it
(every admin route resolves to exactly one section; unknown paths resolve to none).
Add a test that fails when a file under `src/pages/admin` (excluding redirects
and `login`) is not reachable from the tree.

### Step 3: Replace the mega-menu

Top bar: logo, four items, Dev tools, home link, sign out (icons get visible
text on `md` and up). Below it, a generic `SectionNav.astro` (generalize
`OrdersSubNav`) renders the active section's pages as tabs with `aria-current`.
No hover dropdowns. Mobile: a single "Menu" disclosure with a plain list at
normal body size, no slide animations, closed by Escape and outside click. Remove
`aria-haspopup`/`aria-expanded` from the links. Delete the controller class and
the duplicated overlay logic. Keep the skip link and `prefers-reduced-motion`
behavior.

### Step 4: Page chrome

In `AdminLayout.astro`: `h1` at `text-2xl`/`3xl`, description optional and
smaller, `<title>` built as "Page - Section - El Camino Admin". Give Shipping,
Pick Ups and Archive their own titles ("To ship", "Pick ups", "Completed orders")
and drop the blanket fade-in animation on `main`. Footer: keep the theme toggle,
remove the copyright line. Update `OrdersSubNav` consumers to `SectionNav`.

### Step 5: Gate

`pnpm check && pnpm lint && pnpm test:coverage` exit 0; plan 239's smoke spec
passes. Check at 375 px and 1280 px, both themes, with the preview tools.
Screenshots attached to the PR.

## STOP conditions

- Tyler needs a page this plan puts under Dev tools: move it back, do not argue.
- Any admin URL changes in this plan: stop. URL moves belong to plan 248 with
  redirects.

## Done when

Four labelled places cover Tyler's daily work, nothing needs hover, every admin
page has its own browser-tab title, and the nav file shrinks from 773 lines.
