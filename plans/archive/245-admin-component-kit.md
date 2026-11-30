# Plan 245: A small admin component kit (Button, Field, Flash, Toast, EmptyState)

> **Executor instructions**: Done (2026-11-29). Kept as a record.

## Status

- **Priority**: P2
- **Effort**: L
- **Risk**: LOW-MED
- **Depends on**: 239 (soft), 244 (soft)
- **Category**: tech-debt
- **Planned at**: commit `aece013`, 2026-11-29
- **Outcome**: Done; the README row has the details

## Why this matters

Admin has two shared components (`AccentCard`, `AccentCardHeader`). Everything
else is pasted per page, so every page looks slightly different and every change
is a find-and-replace across 30 files. This is the main reason the admin feels
unconsidered. It is also what makes plans 246 to 248 small.

## Current state

- The primary-button class string (`font-sans font-semibold transition-all ...
  text-sm py-1.5 px-4`) is pasted in about 30 places; several pages define
  `BTN_CLASS` and `INPUT_CLASS` constants with slightly different values. Focus
  rings differ: `focus:ring-(--fig-leaf-500,#4d7a2e)` on the orders pages,
  `focus:ring-(--content-body)/30` on settings pages.
- Flash banners (success, warning, danger, neutral) are pasted markup, each page
  with its own auto-dismiss script (`.status-banner`, `.bis-banner`,
  `.saved-banner`). Shipping and pickups never dismiss, so `?shipped=1` stays in
  the URL.
- `shop-status.astro` uses `bg-state-success-surface` classes; every other page
  uses `--status-*` variables.
- `notifications/back-in-stock.astro` has a good undo toast, written inline for
  that page only.
- Empty states are pasted `<div>`s with different padding.
- The dashboard uses hand-pasted inline SVG icons; other pages use `astro-icon`.

## Steps

### Step 1 result: the inventory (2026-11-29)

| Kind | Variants found | Chosen |
|---|---|---|
| Primary button | `BTN_CLASS` in 8 pages (same string), a `py-2 px-3 lg:text-base` large one on the Content pages, a `py-2` one on login | `Button` primary, `md`; the large Content/Performance ones left local (below) |
| Secondary button | Sweet-tea filled (`--ui-button-secondary-*`) on the SKU page, plain outline in the confirm dialog | `Button` secondary = the outline; the sweet-tea one left local |
| Quiet destructive | Solid bordered "Remove" on social (text colour `--ui-button-text` on a transparent background, i.e. near invisible), dashed "Remove" on holidays and Hide | `Button` quiet-danger = the dashed one |
| Input | `INPUT_CLASS` x4 (`px-3 py-2`, ring `/30`), hours `px-2 py-1.5`, login own ring | `inputClasses()` md and sm, one ring |
| Flash | `.saved-banner` x4, `.status-banner` x5, `.error-banner`, login error, all with their own timer; shop-status dismissed errors too | `Flash` by tone; one timer; errors stay |
| Empty state | 3 different paddings | `EmptyState` |
| Toast | Inline on back-in-stock only | `showToast` in the layout |

### Step 1: Inventory and tokens

List every distinct button, input, banner and empty-state variant in
`src/pages/admin` (a short table in this plan). Pick one value per variant.
Use only the `--status-*`, `--surface-*`, `--content-*`, `--border-*` and
`--ui-button-*` tokens already used by `AccentCard`.

### Step 2: Build the kit in `src/components/admin/`

- `Button.astro`: `variant` primary | secondary | quiet-danger, `size` sm | md,
  renders `<button>` or `<a>`, minimum 44 px touch target on `md` and below.
- `Field.astro`: label, control (input, select, textarea via slot or `as`), hint,
  error; wires `for`/`id` and `aria-describedby`.
- `Flash.astro`: `tone`, optional title, `role="status"` or `"alert"` by tone, and
  one hoisted script that, for every `[data-flash]`, removes the banner after a
  delay (never for danger) and strips the known flash params from the URL.
- `Toast` (script + container in `AdminLayout`): generalize the back-in-stock undo
  toast into `showToast({message, actionLabel, onAction})`. Pure logic exported
  and unit tested.
- `EmptyState.astro`: title, hint, optional action.

Per `CLAUDE.md`, scripts are hoisted modules under `src/scripts/` exporting
`init()`; no inline scripts.

### Step 3: Migrate the settings and notification pages

Move `hours`, `contact`, `social`, `navigation`, `banner`, `shop-status` and
`login` onto the kit. The orders pages and back-in-stock are migrated in plan
246, the dashboard in plan 247.

**Verify**: `grep -rn "font-sans font-semibold transition-all" src/pages/admin`
only matches pages 246 and 247 still own; `grep -rn "BTN_CLASS\|INPUT_CLASS"
src/pages/admin/settings src/pages/admin/notifications` is empty.

### Step 4: Visual check

Before and after screenshots of each migrated page at 375 px and 1280 px in both
themes (preview tools). Differences should be consistency fixes only. Attach to
the PR.

### Step 5: Gate

`pnpm check && pnpm lint && pnpm test:coverage` exit 0; plan 239's smoke spec
passes.

## STOP conditions

- A page needs a variant the kit cannot express without a prop explosion: leave
  that one page local, note it here, and report.
- Do not restyle (colors, type scale, radii). This plan unifies, it does not
  redesign; look is a separate decision.

## Done when

Admin pages share one button, one field and one banner implementation, and
success messages clear themselves the same way everywhere.
