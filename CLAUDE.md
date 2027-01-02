# CLAUDE.md

Orientation for coding agents working in this repo. Keep this file in sync
with reality — if a fact here turns out to be wrong, fix this file in the
same change that fixes the discrepancy.

## Stack

Astro 7 (SSR, `output: "server"`) + TypeScript, deployed to Netlify
(`@astrojs/netlify` adapter, Netlify Blobs for caching/admin config).
Square SDK for catalog/inventory/checkout, Resend for email, Cloudinary for
videos uploaded in posts. News posts and legal pages are written in the admin and
kept in Netlify Blobs (WordPress was removed in plan 261). Tailwind CSS v4.

The three `CLOUDINARY_*` variables are optional. Unless all are set, the editor
hides "Upload a clip", pages leave out clips already in posts (no player or
link), and no listing thumbnail is made from one. Clips are uploaded as
`type: private` and played from `/video/private/`, because the original can say
where it was filmed; keep both. The Cloudinary account should have "Strict
transformations" on, which leaves only the copies made at upload time (the
`eager` list in `video-signature.ts`) loadable, so a new delivery
transformation must be added to that list too.

## Commands

- `pnpm dev` — local dev server
- `pnpm check` — typecheck gate (`astro check`) — run this, not `tsc`, before
  considering a change done
- `pnpm test:run` — unit tests (vitest)
- `pnpm test:coverage` — unit tests with coverage; global and per-file
  thresholds are enforced repo-wide in `vitest.config.ts` — see the comment
  block above its `thresholds` key for the current numbers and why they're
  baselined below 80%, and update that comment (not this file) when the
  numbers change
- `pnpm test:e2e` — Playwright e2e tests (separate from vitest)
- `pnpm test:e2e:stub` — Playwright specs (`e2e/*.stub.spec.ts`) that run the
  real PDP/QuickView and the admin pages (`e2e/admin.stub.spec.ts`) against a
  stubbed Square API (catalog, inventory and four fixed orders in
  `e2e/fixtures/`, `playwright.stub.config.ts`) and a stubbed Resend (no spec
  can send real mail; a `FAILONCE-`/`FAILALWAYS-` token in a tracking number
  makes that send fail, and a `FAILUPDATE-` token makes Square refuse the order
  update; see `square-stub.mjs`), with one post and the four legal pages written
  to the store each time the server starts (`site-content.mjs`; do not trash that
  post in a spec); no credentials needed (the
  admin password is a test value set in that config), runs in CI after the
  e2e gate. That config also sets made-up Cloudinary values; specs fake every
  Cloudinary request. The default config ignores these specs. Netlify Blobs
  works in the stub dev server (its own store, `.netlify/blobs-stub`, so a run
  leaves what `pnpm dev` saved in `blobs-serve` alone; `square-stub.mjs` swaps
  the path). It persists between runs, so specs that write to it must clean up
  after themselves. The
  posts spec cannot remove all it makes (trashed posts stay), so records pile up there and have made local runs slow and flaky;
  deleting `.netlify/blobs-stub` resets the store (it is only test data)
- `pnpm build` — production build (`astro check && astro build`)
- `pnpm lighthouse [page names]` — Lighthouse on a spread of staging pages
  (`scripts/lighthouse.mjs`; add new kinds of page to its `PAGES`). Netlify's
  deploy score is one cold run of `/`, so do not judge performance by it
- `pnpm lint` — ESLint (flat config in `eslint.config.mjs`, covers
  `.ts`/`.tsx`/`.astro`)
- `pnpm format` / `pnpm format:check` — Prettier

## Key directories

- `src/lib/square/` — catalog, inventory, pricing, Square API client
- `src/lib/cart/` — cart state
- `src/lib/product/` — PDP controller/UI logic (`pdpController.ts`, `pdpUI.ts`)
- `src/lib/content/` — what the public pages read: posts and legal pages
  (`source.ts`), and their shape (`Article`, `types.ts`)
- `src/lib/posts/` — the post store, block types and editor rules
- `src/lib/cache/` — Netlify Blobs cache layer (`blobCache.ts`)
- `src/lib/admin/` — admin auth helpers (HMAC session tokens, CSRF checks) and
  `navigation.ts`, the one tree behind the admin top bar, the phone's bottom
  bar, the Orders tabs and browser-tab titles
- `src/lib/email/` — Resend email sending
- `src/pages/api/` — route handlers
- `src/pages/admin/` — admin UI (protected by `src/middleware.ts`)

## Deployment and vocabulary

- Staging is `elcaminoskateshop.netlify.app`; production is
  `www.elcaminoskateshop.com`. They are separate Netlify sites with separate
  environment variables, Blobs data and Square webhooks. Production builds from
  a fork (`ElCaminoBoardShop/el-camino`); "Sync fork" there is the release, done
  on purpose, and nothing is committed to the fork directly
  (`docs/adr/0002-keep-the-fork-sync-to-release.md`, plan 210).
- `GLOSSARY.md` defines Item, Product and Variation. Use those words.
- `plans/README.md` indexes every plan; open plans are in `plans/`, finished
  ones in `plans/archive/`.

## Gotchas

- Admin actions that email a customer or change a Square order must ask first:
  put `data-confirm="..."` (plus `data-confirm-action`, and optionally
  `data-confirm-warn-if-empty` / `data-confirm-warning`) on the `<form>`, or on a
  `type="button"` that does its own `fetch`. `src/scripts/adminConfirm.ts`
  (loaded by `AdminLayout.astro`, dialog markup there too) intercepts it, shows
  the native dialog and blocks a double submit. An e2e that clicks one of these
  must then click `#admin-confirm-ok`. One submit button of a form can carry them
  instead, to ask for that button only ("Update and email" on Done). Hide from
  list does not ask: its toast has Undo (`/api/admin/undismiss-order`). Write the message from what the endpoint
  really does (read it; `mark-pickedup` sends no email).
- `BlobCache` (`src/lib/cache/blobCache.ts`) is a cache, not a store for admin
  state: it is switched off in development (memory only), swallows write errors
  (a failed save looks like success), and its in-memory tier trusts an entry for
  the whole TTL by default, so another warm instance can serve a stale value. For
  state that must persist, be visible in the stub e2e, and report a failed write,
  use `getStore` from `@netlify/blobs` directly, as `failedEmails.ts` and
  `dismissedOrders.ts` do (one record per key, `consistency: 'strong'`).
- Square SDK money amounts (`totalMoney.amount` and the like) are `bigint`.
  `JSON.stringify`, and so Netlify Blobs `setJSON`, throws on them ("Do not know
  how to serialize a BigInt"). Convert before storing a Square object, as
  `toJsonSafe` does in `src/lib/email/failedEmails.ts`. Until plan 242 that
  threw inside `storeFailedEmail`, where callers log and swallow the error, so
  no retry record for a failed customer email was ever saved.
- `square-legacy` in `package.json` is an npm alias pointing at
  `npm:square@^44.1.0` — the *current* SDK version, not an old one. The name
  is a historical holdover from an earlier migration. All Square imports use
  `from "square-legacy"`.
- A new admin page must be added to `src/lib/admin/navigation.ts`, or
  `src/lib/admin/__tests__/navigation.test.ts` fails (it lists every non-redirect
  page under `src/pages/admin`). The places are Today, Orders, Posts and Shop
  (plan 264), by Tyler's jobs, not URL folders. A section's first item is its
  landing page; a `hidden` item has no tab and the layout links it back to that
  landing page. Only Orders has tabs. The layout draws all of this and the
  `Page - Section` title from the tree; pages do not render their own sub-nav.
  `src/lib/admin/help.ts` holds the "?" text for a screen (it replaced the Help
  pages): change it when a button changes. The long version is the user guide
  (`/admin/guide`, one chapter a file in `src/components/admin/guide/`, pictures
  in `src/assets/guide/`), which each "?" links into (`src/lib/admin/guide.ts`).
  Change its chapter and picture too, then remake its PDF with
  `scripts/guide-pdf.mjs`. The PDF's address needs no sign-in, so a picture must
  never show a real customer. A screen with its own bottom bar
  passes `hideBottomNav` to `AdminLayout`. The number on Orders is fetched after
  load from `/api/admin/order-count`, so Square never holds up a page; the last
  one is kept in the `admin-orders` cookie (`orderCounts.ts`) and drawn by the
  server, so it does not blink on each page.
- The admin has square corners: no `rounded-*` there (spinners excepted). Its top
  bar is sticky and `--admin-header` tall (`admin.css`), which sticky rows sit
  under. Below 1024px the bar shows the page's name in place of the logo and the
  real `h1` is screen-reader only; a screen with `hideBottomNav` keeps the logo.
  Every screen gets the large title and the same width by default (`titleBar`).
- Admin pages use the kit in `src/components/admin/` (`Button`, `Field`, `Flash`,
  `EmptyState`, plus the toast in `AdminLayout`), not pasted class strings; bare
  controls use `buttonClasses()` / `inputClasses()` from `src/lib/admin/ui.ts`. Show
  "it worked" with `<Flash tone="success">` and a `?saved=1` redirect: it clears
  itself and strips the parameter, and a `danger` flash stays. Never write
  `type="button"` next to a spread that may carry `type="submit"`: both are
  emitted and the browser keeps the first (this silently broke every Save button
  once). The Content pages still have local buttons.
- Shop (`src/pages/admin/shop.astro`, data in `shopScreens.ts`) shows what each
  setting is and takes the everyday changes: close for today, the Sale link (its
  only switch besides Today's; there is no Site menu page) and, from 1024px, the
  banner form. There the switch is its own form that saves by itself once words
  are saved, and the text form then sends `keepActive=1` so it cannot turn the
  banner back on or off. Its posts carry `from=/admin/shop`, and Today's `from=/admin`
  (`homePage` in `returnPage.ts`), so the save comes back; a banner switch also
  sends `only=active`, or the whole banner is overwritten by the form.
- Hours and status, Banner, Shop info, Policies, the Square guide and Recent
  activity open over Today and Shop in a sheet: a link with `data-sheet` loads
  the ordinary page in a same-origin frame named `admin-sheet`
  (`src/scripts/adminSheet.ts`), where `AdminLayout` adds `html.in-sheet` and
  `admin.css` hides the header, title and bottom bar. So a screen needs no
  second copy, and works at its own address too. Netlify's `X-Frame-Options:
  DENY` does not reach SSR responses; if admin pages ever get that header the
  sheet falls back to visiting the page. Opening a sheet pushes a history entry,
  so Back closes it (asking first if something is typed).
- The switches on Today and Shop save in place (`src/scripts/adminAutoSave.ts`):
  the answer's `[data-live]` blocks replace the ones on screen and its flash
  shows as a toast; closing a sheet after a save redraws the same blocks. So
  anything inside a `data-live` block must work from listeners on the document.
- The big card on home is one choice for the whole site (`src/lib/posts/bigCard.ts`,
  key `big-card` in the `site-content-settings` Blobs store), not a field of a
  post: the editor's switch and the list's ⋯ menu both post to
  `/api/admin/big-card`, which saves at once. A pick stays until it is changed; a
  picked draft waits in `next` and takes over by being published. With no pick the
  newest post has it. A post's `featured` is the old per-post tick, read only until
  the first pick is saved (`settle`): do not bring it back. Unpublish and trash let
  go of the pick (`releasingBigCard`).
- A post's section is edited at `/admin/content/sections` and kept as one list
  (key `post-sections` in `site-content-settings`; rules in
  `src/lib/posts/sections.ts`). `SECTIONS` in `types.ts` is only the
  starting list, from WordPress. A post keeps the slug it
  was filed under: a rename changes the name only, and removing a section in use
  points its slug at another (`moved`), so no post is rewritten. Always show a
  section through `sectionOf`, never by matching the stored slug.
- In the Posts list each state of a post changes something of its own, so two can
  show at once: the big card is inverted like the selected tab, a draft is a dashed
  outline with no fill, and amber is only for what needs a fix (the empty photo
  area, a missing Product). Published is the normal state and has no chip.
- The Posts list is cards from 640px (`PostListRow.astro`, a line on a phone),
  and its tabs and search share the title row (`inlineBar` on `AdminLayout`).
  In the editor the publish row (state, Preview, Publish) is its own band under
  the top bar at every width, then the dark formatting bar (dark so it is not
  read as nav), then one filled sheet holding the title and text. It runs the
  width of the window. Publish is off with nothing to publish (`drawStatus` in
  `postEditor/index.ts`), "Discard changes" shows only with changes, and a
  published, unchanged post offers "View on site" for Preview. From 1024px
  `src/scripts/postEditor/sideRail.ts` moves every `data-rail` element (cover, settings, actions) into the column beside the sheet and back under
  it below that, so a new control there needs that attribute, and nothing may
  rely on where those elements sit in the page. Below 640px the bar is one row
  and "Add" opens the rest (`data-extra`), so an e2e on a phone uses `insert()`
  in `posts.stub.spec.ts`.
- The order pages (`src/pages/admin/orders/{shipping,pickups,archive,search}.astro`)
  share `OrderEntry` (a row plus that list's actions, so the search offers the
  same ones), `OrderRow` (a `<details class="order-row">`, closed until tapped),
  `OrdersToolbar`, `src/lib/admin/orderLists.ts` (the Square reads),
  `src/lib/admin/orders.ts` (mapping and search, tested) and
  `src/scripts/adminOrderList.ts`. An e2e must open a row (click its `summary`)
  before using anything inside. The search box is a plain GET form: typing
  filters the list, Enter searches all of them. Orders has one title row drawn
  by the layout (name, tabs, the page's `toolbar` slot with `OrdersBar`). To
  ship, Pick up and Done put the open order beside the list from 768px and over
  the whole screen below it (`src/scripts/adminOrderPane.ts`, `.has-pane` in
  `admin.css`): the rows are still `<details>`, one is always open when wide
  (so an e2e must not expect them closed), and without the script or on Today
  and search they open under the row. Their actions (mark shipped, picked up,
  hide, send ready email) run in place with `fetch`: `mark-shipped`,
  `mark-pickedup` and `dismiss-order` answer JSON when the request has
  `Accept: application/json` (`src/lib/admin/actionResponse.ts`) and still
  redirect to a banner otherwise, so the forms work without JavaScript. Keep both
  paths when changing one of those routes. A failed `mark-shipped` email is
  `ok: true, emailSent: false`: the order is shipped, so the row leaves.
  The pick up "ready" email is sent only by hand. Each send is marked in the
  `admin-ready-emails` Blobs store (`src/lib/admin/readyEmails.ts`) so the row
  says so; marking the order picked up removes it.
  Line items without a catalog id (custom charges) are listed as "Custom item".
  Each item shows its photo, the Variation's else the Item's
  (`src/lib/admin/orderImages.ts`, which never throws).
  "Print slips" on To ship prints a packing slip for the box
  (`PackingSlip.astro`, in each row, shown only on paper; no price, email or
  phone) for each order showing, two to a Letter page (a long order takes a whole one,
  `HALF_PAGE_LINES`): `adminOrderPane.ts` opens
  the rows on `beforeprint` and `admin.css`'s print block hides everything else.
  Shipping labels are not made here.
  While an order fills a phone's screen the
  rest of the page is `inert`.
  Waiting's sizes are closed rows on a phone and open cards from 768px (the
  page script opens them and holds them open).
- Today (`src/pages/admin/index.astro`) is built from bands whose data starts
  before the page renders and is read in `src/lib/admin/today.ts`, which never
  rejects: a source that fails is `{ ok: false }` and shows a plain message in
  its own card, so one outage cannot blank the page. Keep new bands that way. To
  see it, start the stub with `SQUARE_STUB_ORDERS_FAIL=1` or
  `SQUARE_STUB_ORDERS_DELAY_MS=3000`. `src/middleware.ts` marks `/admin/*` and
  `/api/admin/*` `Cache-Control: private, no-store`; do not add a CDN header there.
  "To do" (`TodayToDo.astro`, `loadToDo`) lists failed customer emails, orders to
  ship, pick ups, then sizes people wait on that are in stock; it says "Nothing
  waiting" only when all three sources loaded. A failed email is sent again or
  marked handled in its own row (`src/scripts/adminEmailIssues.ts`); there is no
  Email issues page. An order row on
  Today is the same slip as on its list (`OrderEntry`), with the same actions
  run in place by `adminOrderList.ts`. "Tell them" posts to `send-back-in-stock` with
  `from=/admin` so the answer comes back to Today. "Recent activity" is a band like
  the others (`loadActivity`, never rejects, sign-ins left out).
- A spec that reaches a `data-confirm` form by a redirect or a link must wait for
  `page.waitForLoadState('load')` before clicking: the URL changes before the
  page's scripts run, and a click before `adminConfirm` is wired posts without
  asking (this made two specs flaky).
- The old admin URLs under `/admin/settings/*` and `/admin/notifications/*` (and
  `/admin/back-in-stock`) are 301 stubs to `/admin/storefront/*` and
  `/admin/orders/back-in-stock`: an email already sent links to the old
  back-in-stock address, so do not delete them (`/admin/orders/email-issues`
  redirects to `/admin` the same way). Open/closed lives on one page
  (`/admin/storefront/hours`). Holiday, hours and banner rules are pure functions
  in `src/lib/admin/storefront.ts`, shared by the page, its script and the server
  route; change a rule there, not in one place. A holiday with `open` and
  `close` is a short day; `holidayOn` in `src/lib/openStatus.ts` (one-time beats
  yearly) is what the badge, Shop page, Today and checkout's `nextPickupTime`
  all use, so pickup times skip closures (a forced close with no end date only
  skips the day of ordering). The shop-status blob is saved
  whole (read, change, write), so two saves in the same instant can drop one.
- The banner is words only; hours change by holidays and the forced open or
  closed. A holiday (`notice`) or forced close can carry its own words, which
  `closureNotice` (`openStatus.ts`) puts across the site in place of the banner
  (a holiday's from `NOTICE_DAYS` before). It never touches the saved banner.
- On a Storefront page with several forms, give each editable form
  `data-keep="Name"` so saving one does not drop what is typed in the others
  (`src/scripts/adminKeepEdits.ts`). A list's Remove form takes
  `data-undo-remove` / `data-undo-restore` for Remove with Undo in place
  (`src/scripts/adminUndoRemove.ts`; its route answers `{ ok, removed }` to
  `Accept: application/json`). Without JavaScript both fall back to a plain
  post.
- Who is signed in, and what they did (plans 253-256). `ADMIN_ACCOUNTS` (a JSON
  object of name to password, `src/lib/admin/accounts.ts`) gives each person their
  own password; the login form still asks for a password only and the password
  names the person. The old shared `ADMIN_PASSWORD` keeps working as "Admin", and
  sessions signed before accounts existed are read as "Admin". A session's key is
  made from its own account's password, so changing one person's password signs out
  only that person. Every handler in `src/pages/api/admin/` must call
  `isAdminAuthenticated` before doing any work and `recordActivity` after it succeeds,
  except the routes named in `NO_ACTIVITY` there (autosave and the like)
  (`__tests__/auth-coverage.test.ts` fails otherwise); the middleware does not guard
  `/api/admin/*`. `recordActivity` (`src/lib/admin/activityLog.ts`) never throws,
  writes one sentence per action (what, and an order's short id, never a customer's
  name or email), keeps the newest 500 up to 90 days, and feeds `/admin/activity` and
  each settings page's `<LastChanged page="...">`. Failed logins are counted in the
  `admin-login-attempts` Blobs store (`loginAttempts.ts`), not in memory, so the 8
  per 15 minutes limit holds across function instances; if Blobs is down it falls
  back to memory rather than locking anyone out. The stub e2e keeps both stores in
  `.netlify/` between runs, so a spec that logs in or saves leaves entries (the log
  prunes itself when listed).
- Admin routes (`/admin/*`) are protected by `src/middleware.ts`, which
  verifies an HMAC session cookie via `src/lib/admin/auth.ts`. Login is at
  `src/pages/api/admin-auth.ts`.
- `docs/` is gitignored except `docs/adr/` (architecture decision records,
  tracked). The ignored part contains many historical implementation-plan
  files — they are not a maintained index and may describe pre-implementation
  state. Verify against the actual code before trusting one, especially
  anything claiming a feature is "not yet built."
- Test coverage thresholds in `vitest.config.ts` will fail the build if a
  change drops coverage below the configured minimums — run
  `pnpm test:coverage` before considering a non-trivial change done.
- Product pages are CDN-cached (`s-maxage=300`, stale-while-revalidate, durable)
  and tagged `product-<itemId>`, `products` and `variation-<id>` per variation
  (`productCacheTags` in `src/lib/cache/cdnPurge.ts`; the quick-view API uses the
  same). The Square webhook (`src/pages/api/webhooks/square.ts`) clears the blob
  caches and then purges those tags with `purgeProductPages`, so stock and
  catalog edits show up without waiting out the TTL. `purgeCache` only has
  credentials inside a deployed function: in dev and tests it fails and is
  logged, never thrown. Home, news, news tag pages and `/sitemap-news.xml`
  carry the `posts` tag (`purgePosts`, for a publish from the admin), and so
  does `/news/[slug]`, with the tags of any Products in it (`no-store` if the
  catalog could not be read). Shop
  listing pages (`/shop/*`, sale, category) are not tagged; they expire on their
  TTL (category stock can lag by about 6 minutes, by design). The PDP also
  re-checks stock on load
  (`refreshInventory`) as a backstop.
- The product page is photos stacked beside one info panel (plan 263). Both
  columns are held by `src/lib/product/stickyColumn.ts`, which moves the sticky
  offset with the page: the shorter column stays in view, one taller than the
  window stays reachable, and opening a row does not throw it off screen. A fixed
  CSS `top` would undo this, and so would letting the photo column stretch (it
  needs `md:self-start`). The photo column is at most half the page and
  720px, and no wider than the window's height less `--header-height` (which the
  page script sets), so a square photo always fits. The panel is a
  stack of `.pdp-block` blocks 4px apart. "Before you buy" rows (`PanelRow.astro`,
  the size guide is one) open in place, not in popups. The pickup row states the
  2-hour lead time that `nextPickupTime` enforces: change both together. On a phone nothing is fixed over the
  page (a buy bar was tried and removed because it covered the options); the size choices stay
  on the first screen (`e2e/pdp-a11y.stub.spec.ts`). The whole panel stops at 600px
  and a solid band (a background on `.pdp-columns` in `global.css`, not an
  element) fills the rest of the row beside and under it. The
  panel is at least as tall as the first photo, so no sliver is left under it.
  Spacing follows the home page: 4px between separate blocks (and off the window
  edges), and the same between the parts of one block: every grid line is 4px,
  public and admin (there is no 2px spacing). Sticky headings draw their
  line with a border in `--border-secondary`, not a gap, so content is cut by it
  when it scrolls under. A second button beside a primary one is
  `<Button variant="quiet">`. In the buying area the options are a grid (`.pdp-rows` in `global.css`): a
  label block, then cells that share the width, 4px apart, running to the
  column's edges. Keep that grid. A choice struck through is sold out; one
  hatched without the strike can be bought but is not made with the other pick,
  and pressing it changes that pick (`isAttributeValueElsewhere`). Only what can be pressed is rounded; labels and
  single values are square filled blocks. Sold out, the email row replaces the
  button. Product page cells and Quick view cells differ (Quick view's are denser):
  `attributeChipClass`'s `withMarker`.
- The header menu (`Nav.astro`) lists a section's subcategories as cells: from
  1024px they hang under the section's name, over the page; below that they sit
  inside the section. A full-width row under the header was tried and dropped
  (too far from the pointer; one that stayed on category pages pushed the page
  down). The header is not redrawn when a filter changes the address, so
  `nav-client.ts` moves `aria-current` on `filterchange` and `popstate`.
- A product card's photo sizes live in `src/lib/image/productCard.ts`, read by
  the card and by the category page's preload of its first photo: a preload that
  asks for anything else downloads the photo twice. Only the first two cards of
  a listing load at once (`priority`); the rest are lazy. Square's catalog photos are on
  a regional S3 host and go through the Image CDN with the format left to it
  (forced AVIF came out larger), so they have no AVIF or WebP set of their own:
  never assume a format exists.
- A listing's filter column is exactly one product card wide: the page has one
  column more than the card grid (`styles/listing.css` and `ProductGrid.astro`,
  change both). `listing.css` is the whole listing frame (toolbar over the grid,
  filter column, phone bottom bar and sheets) and News uses it too, so a change
  there changes both. A card holds its photo in a 4px frame of its own colour that
  turns page colour on hover. On desktop an open Category or Brand group is at
  most 15rem (five rows and a half, so a cut row says there is more) and scrolls
  inside itself; the column scrolls too when the window is too short. No group's
  height depends on what else is open: a Brand group that took the leftover room
  shrank to two rows. Group headings have no fill; a 4px line in the card colour
  ends each group, open or shut. Gaps are 4px there as everywhere. That filter
  look lives in `src/styles/filters.css`.
  Sort is one menu (`SortMenu.astro`, `scripts/sortMenu.ts`) over the grid on
  News and every listing; it only sends a `sortpick` event, which each page's
  filter script acts on. A phone has Sort radios in the bottom bar's sheet
  instead. News filters on the server, so its chips and "Clear" are links, and
  its tags are found by typing, never listed. News grid and list cards are blocks
  4px apart (label and date in their own cells); the list is two across only from
  1440px, to keep lines readable. A grid photo is square, like a product card's.
  Its two sizes live in `src/lib/image/newsGrid.ts` (the retina one is
  compressed harder so it weighs no more), read by both the card and the News
  page's preload: they must match or the first photo downloads twice. News folds
  Category into the phone's Filter sheet (two bottom buttons, where a shop
  listing has three). The home page's masonry article cards are separate and
  stay as they are. A post's tag is `Tag.astro` everywhere (post page, home
  card); it is a link, so a home card is a block with its own link stretched over
  it (`.card-link`), never an `<a>` around the whole card.
- A stock count ("2 available", "Last one") shows on the product page and Quick
  view only when some Variation of the Item has two or more
  (`countWorthShowing` in `stockCount.ts`): most stock is one of each. The Stock row
  goes with it unless it has a sale flag, cart note or (Quick view) "Out of
  Stock" to show.
- Quick view (`QuickView.astro` + `quickViewController.ts`) is the product
  page's grid, denser, with a pinned footer (accepted there, not on the product
  page). Its header is `DrawerHeader.astro`, shared with the cart drawer
  (`MiniCart.astro`), so change both there. Its thumbnail strip is never shown: it is the list `gallery.ts` reads
  for which photo is up, so do not remove it. It shares `PDPUIManager`, so any
  element the manager finds by id needs a Quick view id or `null`, or Quick view
  on a product page changes the page behind it.
- Cart drawer (`MiniCart.astro` + `scripts/mini-cart-client.ts`, desktop only)
  and cart page (`cart.astro` + `scripts/cart-page-client.ts`, the only cart
  below 1024px): a sold-out line stays, outside the subtotal, and is not sent to
  checkout. Stock the server could not check (`unknown`) is not sold out. A
  line's stored `price` is only a snapshot: checkout charges the catalog's, so
  `/api/sale-info` answers the current regular price too and the cart takes it on
  load and on add. No
  "Last one" or "N left" labels: most stock is one of each. Shared line rules are
  in `src/lib/cart/lines.ts`, the Undo row in `undoRow.ts`. A quantity above
  stock is lowered with a toast by the drawer (only while it is open); the cart
  page labels the card instead ("Qty 3 to 2", and "Price drop" from
  `item.priceDropped`).
- Cart page: cards are drawn by `src/lib/cart/pageCards.ts` (sold out first,
  quantity is a figure with − and +, never typed). Delivery is two tabs, Ship
  to Me preselected, with no Confirm step: "Continue to Payment" is off only when
  nothing can be bought, and pressing it marks missing fields
  (`src/lib/cart/checkoutForm.ts`). `fulfillment-selector-client.ts` owns the
  tabs and fields and announces `cart:fulfillment`; the page script owns totals
  and the free-shipping line. Below 1024px the items fold into one row
  (`#items-toggle`), so an e2e on a small screen must open it first.
- The style guide (`/admin/content/styleguide`, parts in
  `src/components/admin/styleguide/`) renders the real components, so add a new
  shared one there. Colour values are read from `global.css`
  (`src/lib/admin/styleguide.ts`) because Tailwind only emits a colour variable
  that something refers to. Its test fails when a palette stop comes into or out
  of use, or an icon is added or dropped: update the list it names.
- A social link's icon comes from its platform (`socialIcon`,
  `src/lib/socialLinks.ts`), never the saved `icon`: naming an icon that does not
  exist throws, and the footer and menu are on every page (TikTok did this).
- Never remove or flatten a fade or entrance animation to win paint time. Chrome
  leaves an `opacity: 0` element out of LCP until it shows, so start it at 0.001
  instead (`opacity-[0.001]` as on a post's cover, or a `from` keyframe at 0.001
  as in `card-entrance.css`): it looks the same and counts from the first paint.
- Every card grid (listings, News, home) has one entrance,
  `src/styles/animations/card-entrance.css`: fade from 0.001, grow from 0.95 and
  rise 10px in a wave. The timing is the one tuned on production (0.5s, 0.2s below
  1024px; each grid has its own steps there): do not shorten, sharpen or drop
  part of it without asking. It runs off the `opacity-100` class, so never
  re-hide server-shown cards from a script; `src/lib/ui/revealCards.ts` shows the
  waiting ones. A card's place is `--i`, its grid's `[--cols:n]` sits beside each
  `grid-cols-n` (change both), and a product card without `--i` has no entrance
  (only the first 16 get one). A page reached by a link waits for the page change
  (`arrivalWait.ts`). The dev server can keep serving the old CSS after an edit
  there: touch `global.css`.
- No page-only `<script is:inline>`. Every response gets its own CSP nonce
  (`src/middleware.ts`). On a client-side navigation Astro's router skips an
  inline script only if that exact script already ran in this document;
  otherwise it re-creates it with the *destination's* nonce, which the browser
  (still enforcing the first page load's nonce) blocks, so the script is dead
  whenever its page is reached by soft navigation, which is the normal way. This
  broke the Size Guide button on apparel product pages (plan 235). Put page
  logic in a hoisted `<script>` (bundled to an external file, allowed by
  `script-src 'self'`) that exports `init()`, as in `src/scripts/`; JSON-LD
  data blocks are fine. An inline script is only safe if it is rendered,
  byte-identical, on every page (`BaseHead.astro`). `src/__tests__/inlineScripts.test.ts`
  enforces this with an allowlist that says why each exception is safe.
- Every cacheable `Netlify-CDN-Cache-Control` (one with `s-maxage`) must include
  `durable`. Without it Netlify stores the response at one edge node and, measured
  on production, never reuses it, so the page renders at the origin on every
  request whatever its headers say (plan 236; home, news, category and the shop
  pages were in that state until plan 237). The header is valid either way, so
  nothing fails: `src/__tests__/cdnCacheHeaders.test.ts` enforces it, with an
  allowlist for responses that cannot be cached (a POST). Check a deployed route
  with `curl -sD- URL` twice and read `cache-status` (`Netlify Durable; hit` and a
  growing `age` mean it is cached). A cached page is served with its one nonce to
  every visitor for the cache window, so the CSP nonce is not secret there
  (accepted, plan 235).
- Public pages import news and legal content from `@/lib/content/source`, never
  from the store. The admin cannot make a legal page: a new site gets its four
  from a backup (`scripts/restore-content.mjs`). Records with a `wp-` id came from
  WordPress; their ids stay as they are.
- Our posts and photos (Blobs stores `posts` and `media`) are the only copy of
  what the shop writes: run `scripts/backup-content.mjs` (README, "Back up
  content") before a bulk change; `scripts/restore-content.mjs` puts a backup back, or on
  another site, and never replaces what is there. A post body is made of the block types in
  `src/lib/posts/types.ts`.
- A news post page is a square cover beside the title, then our own posts in
  bands (`src/lib/posts/bands.ts`): text reads down a centred column with a
  filled cell either side; photos, Product blocks, events and wide videos run
  full width, and two photos in a row share one. A post with exactly one event
  says date, time, place and sign-up under the title (`PostEventFacts.astro`);
  its words and photo stay in the text where it was written (`liftEvent.ts`),
  and several events stay as cards. A post with exactly one one-Product block
  holds it beside the first text (from 1024px; below that it follows the text);
  with no text it is one card, centred. Nothing else sits beside the text.
  Text is never set off to one side: that was tried and was hard to read.
- Every post appears on the News page (`/news`),
  where `shop-news`, `news` and the `event` tag are filters. The Shop page
  (`/the-shop`) shows no posts: its news teaser and category strip were removed
  as not what visitors come there for. Plan on a post being found on `/news`
  only.
- `pnpm dev` runs `rm -rf .astro && sleep 1` before starting the dev server —
  this clears Astro's `.astro` cache directory and pauses briefly before
  Astro regenerates it. Both pieces were added incidentally in unrelated
  feature commits with no explanatory message, so the original motivating bug
  isn't recorded — treat it as a deliberate cache-freshness safeguard rather
  than dead cruft, but confirm with the maintainer before removing it.
- `@emnapi/core`, `@emnapi/runtime` and `@tybys/wasm-util` are pinned as
  devDependencies on purpose. `astro check` loads `@astrojs/astro2tsx`, a
  WebAssembly module that needs them resolvable from the project root. Without
  the `@tybys/wasm-util` pin the first Netlify build after the astro 7.4.12 bump
  died with `Cannot find package '@tybys/wasm-util'` (exit code 2) even though
  the same lockfile built fine locally and on GitHub Actions. Do not drop them
  as unused, and re-check them when `astro` or `@astrojs/check` is bumped.
- Netlify builds are limited, so `[build] ignore` runs `scripts/netlify-ignore.sh`
  (exit 0 skips; tested by `src/__tests__/netlifyIgnore.test.ts`): a **PR deploy
  preview or branch deploy builds only when the head commit's message contains
  `[preview]`**, and any deploy is skipped when only `plans/`, `docs/` or markdown
  changed since the last built commit. Production (the staging site's master)
  builds on any change that ships. It fails safe: a doubt always builds. Add
  `[preview]` to the commit message only when a real Netlify deploy is needed (CDN,
  Image CDN, Lighthouse); verify everything else locally (`pnpm build`, the
  Lighthouse-through-a-proxy method in `plans/README.md` row 220). `[skip netlify]`
  does not stop PR previews. Don't push throwaway commits to a PR branch.
- `.husky/pre-commit` checks only what is staged: Prettier on the staged files,
  ESLint (`--max-warnings 0`) on staged code, then, if any `.ts`/`.tsx`/`.astro`
  is staged, `pnpm check` (whole-project) and `vitest related --run` on those
  files. A docs-only commit runs only the format check. A change to
  `package.json`, the lockfile, `pnpm-workspace.yaml`, `vitest.config.ts`,
  `tsconfig.json`, `astro.config.mjs` or `eslint.config.mjs` runs the whole
  suite. `vitest related` is a heuristic and can miss a test that reaches a file
  only indirectly, so CI (which runs everything) is the real gate; do not read a
  passing hook as a passing suite.
