# 257: Write posts in the admin, without WordPress (design)

- **Status**: Approved by Travis 2026-12-22 (with video upload, more embeds and
  Quick View added; event blocks added the same day). Implemented by plans 258
  to 261.
- **Date**: 2026-12-22
- **Reviewed**: 2026-12-22, checked against the code and Netlify/Tiptap docs.

## Why

Tyler runs the shop and needs to publish simple posts that can sell things.
WordPress asks him to learn a second product, and featuring a Product means
building HTML in SKU Reference and pasting it into a Custom HTML block that
WordPress cannot preview. Travis believes this is part of why Tyler has not
started.

## Goals

- Tyler writes and publishes a post on his phone, with the login he already has.
- He adds a Product by searching its name and seeing its picture, and readers
  can buy it from the article.
- What he previews is what visitors get.
- Nothing he has typed is lost by switching apps, losing signal, being signed
  out, or one bad save.
- No deploy to publish, and no new paid service or account.

**Done means:** on staging, on his own phone and with no help, Tyler publishes a
post with a title, a photo, a YouTube video and a Product. The switch below does
not happen until he has.

## Not goals

Page layouts, columns, galleries, slideshows, buttons, team-member blocks, an
event calendar or collecting RSVPs, comments, scheduled publishing, author roles, sharing a draft with
someone who is not signed in, embeds from providers not listed below.

## This has failed if

- Tyler needs to type a SKU, paste code, or read a help page to publish.
- Writing or a published post is lost.
- Existing post, tag or legal page URLs change.

## Approaches

| | What it is | Trade-off |
|---|---|---|
| **A. Editor in `/admin` (chosen)** | Tiptap editor, posts in Netlify Blobs | Best fit for Tyler. Most code, and we maintain it. |
| B. Keystatic, content in a second repo | Ready-made editor, read at request time | Less code. Product is picked by typing a SKU; images need extra wiring. |
| C. Sanity | Hosted editor | Polished, but another vendor and account. |

Keystatic inside this repo was ruled out: every save is a commit, so every post
redeploys the site, and commits to `production` break ADR 0001's fast-forward
rule. Travis picked A.

## Tyler's path

**Find it.** "New post" on Today, and Posts under Content.

Posts list:

```
Posts                                        [ New post ]
  We won an award          Published               Mar 31
  Summer deck drop         Draft          saved 2 min ago
  New wheels are in        Published · unpublished changes
  ⚠ Holiday hours          Published · 1 product missing
Pages: Privacy · Returns · Shipping · Terms
```

**Write.** One screen, title and body first, so he can start typing at once. The
rest sits under "Post settings".

```
‹ Posts                       Saved ✓     [ Preview ]
[ Title                                              ]
[ body...                                            ]

▸ Post settings: cover, section, event, feature, tags, summary

[ B  I  H  list  quote  link │ + Photo  + Video  + Product  + Event ]
```

The toolbar stays above the phone keyboard. Targets are at least 44 px. Every
button has a text label or accessible name and shows when it is active.

**Publish.** One button, one confirmation that lists what is missing. A missing
title or empty body blocks it; a missing cover only warns. Then:

```
Published ✓
[ View post ]  [ Share ]  [ Copy link ]
The News page and home page catch up within a few minutes.
```

**Fix a typo later.** Open, edit, "Publish changes" or "Discard changes".

## Behaviour

### Writing

Paragraphs, two heading levels, bold, italic, bulleted and numbered lists,
quote, divider, link, photo, his own video, embeds, Products. Pasted formatting
outside this list is dropped.

- **Links**: select text and paste a URL, or use the link button.
- **Embeds**: pasting a link on an empty line turns it into a player for
  YouTube (`youtu.be`, `watch`, `shorts`, `embed`), Vimeo (including unlisted
  links), Instagram (posts and reels) and TikTok (full video links, not the
  short share links). Tracking parameters are ignored. Any other link stays a
  link. Each is a plain iframe: no third-party script runs on the store, and
  each has a "View on ..." link under it in case the player is blocked.
- **His own videos**: "+ Video" picks a clip from the phone, up to 100 MB (about
  a minute and a half of 1080p). It uploads with a progress bar straight to
  Cloudinary, which converts it so every browser can play it. Larger clips are
  refused before upload, with the suggestion to post them on YouTube.
- **Photos**: from the camera roll or camera, several at once. Each is shrunk on
  the phone to about 2000 px before upload, which also drops location data. It
  shows progress, and a failed upload can be retried without losing the post.
  Caption optional. Alt text is prompted for, never required.

### Products

"+ Product" opens a search by name, showing photo, name, price and sold-out
state, with multi-select. One Product renders as a card, several as a grid.

In the article they are the shop's own `ProductCard` with a "Quick view" button
that is always visible, on phones too. Quick View has the same buying choices as
the product page, so readers add to cart without leaving the article. Price, sale
and stock are read live.

A Product deleted in Square is left out of the public page and flagged in the
list and editor, with its stored name prefilled in the search. **A failed
catalog read is not a deleted Product:** nothing is flagged, and the page is not
cached without it.

### Events

"+ Event" opens a short form: name and date (both required), start and end time,
location (starts as "El Camino Skate Shop"), description, sign-up link with a
"registration required" box, and an optional photo from the phone. It shows as a
card in the article, can be reopened and changed, and ticks the post's "Event"
box so the News filter finds it. Featured gear is an ordinary "+ Product" below
the card. Once the date has passed the card says so and drops the sign-up link.

Search engines get schema.org `Event` data with the shop's real address
(`site-config.ts`) when the location is the shop, and only the place name
otherwise. The old WordPress block sends a placeholder address; do not copy it.

### Saving, publishing, undoing

- Drafts save a moment after he stops typing, and when he leaves the screen.
- A copy is also kept on the device until the server confirms it. If the save
  fails (no signal, signed out after 7 days), the editor says so, keeps the text,
  and lets him sign in and carry on.
- Publishing is a separate step. Editing a published post changes only the
  draft until he publishes again.
- The last 10 published versions are kept, and any can be restored into the
  draft.
- "Unpublish" takes a post off the site. "Delete" moves it to Trash, restorable
  for 30 days. Both ask first.
- If the post changed on another device, the save is not applied. He is offered
  "Open the newer one" or "Keep mine as a copy". Nothing is discarded silently.

### Fields

- **URL**: from the title at first publish, fixed after, made unique if taken.
- **Summary**: first paragraph unless he writes one.
- **Author**: the account's name; "El Camino" for the shared account. No avatar.
- **Date**: set at first publish. Imported posts keep theirs.
- **Sections**: Shop News or Classic Vid, the two in use. **Event** is a
  checkbox (the existing `event` tag).
- **Tags**: typed, with existing ones suggested.
- **Cover**: optional. Without one, a video's thumbnail, else the placeholder.
- **Feature on home page**: the newest featured post leads; other featured
  posts appear as ordinary ones.

### Legal pages

The four existing pages use the same editor, publish step and version history.
They cannot be added or deleted. The built-in fallback text stays.

### Sharing

A post page sends its cover as `og:image` and its summary as the description, so
a shared link shows the post. Today it sends neither.

## How it fits the site

- **Storage**: `getStore` with `consistency: 'strong'`, never `BlobCache`. One
  record per post, holding draft and published separately; earlier versions in
  their own records. Writes are conditional (`onlyIfMatch` / `onlyIfNew`).
- **Listing speed**: news, home and tag pages must not read every post record on
  each request. Keep a summary index (title, slug, date, cover, tags, plain text
  for search), rebuildable from the posts.
- **Format and safety**: the editor's JSON, not HTML. The server validates it on
  save and renders only known blocks. Link protocols are limited to http, https,
  mailto and relative; video ids are parsed, never passed through.
- **No editor code on public pages.** Posts render on the server.
- **Admin API**: every handler checks `isAdminAuthenticated`. Publish,
  unpublish, delete and restore call `recordActivity`; **autosave and product
  search must not**, or they would push all real history out of the 500-entry
  log. `auth-coverage.test.ts` requires the call in every route file, so it needs
  a named exemption list.
- **Images**: stored in Blobs under unguessable names, served by a public route
  with long caching and `nosniff`; type checked from the file's bytes, no SVG.
  Width and height are stored. Upload stays under 4.5 MB (Netlify's effective
  limit for binary requests).
- **Image resizing**: `toNetlifyImageCDN` returns relative URLs unchanged, so it
  and the enhanced optimizer must learn the media route, or uploads are served
  full size. `og:image` needs an absolute URL.
- **Caching**: post and legal pages set no CDN cache today; leave it so, and
  edits show at once. Home and news are cached for 5 minutes (served stale while
  revalidating); purge a `posts` tag on publish as a bonus only, since a purge
  has not been shown to reach the production domain.
- **Outages**: if the store cannot be read, listings say so with `no-store`, so
  an empty list is never cached, and a post page answers 503, not 404.
- **Sitemap**: post URLs are collected at build time today. Serve them at request
  time and list that sitemap in the index or `robots.txt`.
- **CSP**: bundled scripts only. `frame-src` gains Vimeo, Instagram and TikTok;
  a new `media-src` allows Cloudinary. `img-src` does not allow `blob:`, so photo
  previews must not rely on object URLs.
- **Video hosting**: Cloudinary's free plan (25 credits a month, about 1 GB of
  storage or viewing each; 100 MB per file; no card). Its limits are soft: it
  asks to upgrade rather than charging. The upload is signed by our admin
  endpoint and goes browser to Cloudinary, so it never passes through Netlify.
  Each site has its own keys; the production account is Tyler's (ADR 0001).
  Netlify Blobs was ruled out for video: no conversion (iPhone clips may not
  play elsewhere) and video bandwidth would spend the credits the store runs on.
- **Admin conventions**: add the pages to `navigation.ts`; use the admin kit and
  `data-confirm`.
- **Backup**: Blobs is the only copy, so a script (run by the developer, not a
  button for Tyler) downloads posts and images.

## Moving over

1. **Build and import.** An admin setting, "News comes from", starts on
   WordPress. "Import from WordPress" copies posts, tags, summaries, dates,
   cover photos and the 4 legal pages. It lists anything it cannot convert,
   never duplicates and never overwrites edits made here. While the setting is
   WordPress, the editor says plainly that publishing is not live yet.
2. **Tyler tries it on staging.** Fix what trips him.
3. **Switch** the setting to Admin. Switching back is instant if something is
   wrong, and needs no deploy.
4. **Remove** WordPress code once it has held: client, parser, blocks, types,
   `BlogProductCard`, embed-code reference pages, the WordPress help page and
   demo, image and CSP allowances, the setting itself. Update CLAUDE.md. The
   WordPress site is left alone.

Staging and production have separate data (ADR 0001): import and switch on each.
Posts written on one do not appear on the other.

## Constraints and dependencies

- **Production is the fork**, updated only at a release (ADR 0002). Tyler can
  trial on staging now; the real site has this after the next release.
- **Product picks do not survive the Square switch.** Production is on Square
  Sandbox today and its ids differ from real ones. Do plan 210 before he writes
  product posts there, or he will pick them again.

## Decided by Travis (2026-12-22)

- Instagram embeds: yes.
- Tyler uploads his own videos, and embeds YouTube and other online players.
- Readers buy from an article through Quick View.

## Risks

- **Instagram's iframe address is not in Meta's documentation.** The documented
  way loads Instagram's script, which we avoid on a store. If the iframe stops
  working, the "View on Instagram" link still works and the script is the
  fallback.
- **Cloudinary is a new account** and a second place content lives. Deleting a
  post does not delete its video there.

## Left to the builder

Record layout, rendering method, picker and editor styling within the admin
kit, save timing, test split (stubbed e2e must cover writing and publishing at a
phone viewport, with WordPress stubbed for the importer).

To verify while building: HEIC photos from an iPhone upload and display the
right way up; the Image CDN serves the media route on a deploy preview;
conditional writes behave in the local Blobs server; the toolbar stays usable
with the iOS keyboard open.
