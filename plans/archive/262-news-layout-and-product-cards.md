# 262: News post layout B and new product cards

> Spec and plan in one. Approved direction: mockup option B (2026-12-23),
> `docs/concepts/cards-articles/v2.html` (gitignored, on Travis's machine).
> Base: `origin/master` at `d1f5412`. Status: DONE (merged 2026-12-23, #101; Lighthouse on the preview 99 phone, 100 computer). Cards revised the same day, see "Card revision".

**Goal:** news posts read as a tight grid of cells, and every product card shows
its sizes and a Quick view button that can be found.

## What stays

Hero, tags, Share, and Previous/Next on `/news/[slug]`. Legal pages (they share
`PostBody`). WordPress-sourced posts. The editor: Tyler gets nothing new to fill
in, because event, products, video and photo blocks already exist.

## Design

**Post body.** Blocks are grouped into bands, 4px apart:

- Text, lists, quotes, photos, Instagram and TikTok: one centred cell, the
  current reading widths. Consecutive blocks share a cell.
- Products and event: full width.
- YouTube, Vimeo and landscape uploaded clips: full width, filling the cell.
  A portrait clip (phone footage) stays in the reading column.
- A post with under 200 characters of text is set larger and centred.

**Event.** Date, Time, Where and Sign up become a row of cells (stacked on
phones). Name, description, photo, "This event has passed", "Registration
required" and the structured data are kept.

**Card.** Photo (square, filled), brand, name, sizes, then two cells: price and
Quick view. Sold out: "Notify me", which opens Quick view on its back-in-stock
form. The link and the button are siblings (today the button is inside the
link). One or two products in a post are wide cards: photo beside details, name
as a headline.

**Sizes.** Only sizes in stock, in Square's order. A product with no size
attribute shows no line.

**Stock.** Sold out means every Variation is out, on every card. Today the shop
grid reads only the first Variation, so a product whose first size is gone shows
as Sold Out (found by reading `ProductGrid.astro`, not yet reproduced). Unknown
stock is never shown as sold out.

**Widths.** Below 640px a card is one link to the product page, one card per
row. From 640px up, Quick view. This changes two things: tablets gain Quick view
on shop pages (today 1024px and up), and phones lose it inside posts.

## Card revision (2026-12-23, after review)

Replaces the separate price and Quick view cells described above, wherever they
differ. A card is one block with no gaps inside; rows of cards are 24px apart.
The last row has the price on one side and the action on the other, flush in the
corner, and article list rows follow the same rule. The action (`CardAction.astro`)
is a quiet tinted cell in Cabin with its own mark (`peek`, `notify`), not a site
button: the whole card opens the product page, which is the main action. On
narrow cards the old price hides and the words shorten to "View" and "Notify".
Badges use one fixed pair of colours in both themes. Not done: the product page's
"More in" cards are still a different design.

## Tasks

Each starts with a failing test.

1. **Card stock.** `src/lib/product/cardStock.ts`:
   `cardStock(products): Promise<Map<string, { soldOut: boolean; sizes: string[] }>>`,
   one batched inventory read. `src/lib/posts/catalog.ts` `soldOutIds` moves onto
   it. Tests: first size out and second in stock is not sold out; out sizes are
   dropped; gift cards never sold out; a failed read gives no sizes and not sold
   out.
2. **Card.** `ProductCard.astro` takes that result and a `wide` flag. One Quick
   view path (`.quick-view-trigger`, handled by `quickViewController`): delete
   the card's own listener and `PostProducts`' second button. Keep
   `.product-card` and its `data-*` attributes, which filtering reads.
3. **Shop grids.** `ProductGrid.astro`: use `cardStock`, 4px gaps, one column
   below 640px. Filtering, sorting, load-more and "In stock only" must still work.
4. **Post bands.** `src/lib/posts/bands.ts`: `bandsOf(blocks)` returns
   `{ wide: boolean; blocks: Block[] }[]`. `PostBody` draws them only when asked
   (news posts, and the editor preview through `PostArticle`).
5. **Event cells.** `PostEvent.astro`.
6. **Verify.** `pnpm check`, `pnpm test:run`, `pnpm test:coverage`,
   `pnpm test:e2e:stub`; screenshots at 390, 800 and 1280px of shop, sale,
   category and one post of each kind; Lighthouse on a post and on `/shop/all`.

## Review focus

- A product with many sizes (10+) on a narrow card: the size line must not push
  the foot out of line with its neighbours.
- A catalog read or stock read that fails: cards still draw, nothing claims to
  be sold out, a cached page is not kept that way.
- A post that is only a cover and one line, or only products.
- A legal page must look exactly as before.
- Listing pages now read stock for every Variation: check the page is not slower.

2px split (2026-12-23, after review): the card is no longer one block. 2px of
page shows between the words and the price row, and between price and action, as
on the homepage tiles; rows of cards keep their larger gap. Text cells no longer
change colour on hover (the hover colour is the page's and erased the lines).
Notify me is outlined all round; the article list draws the same line round its
corner action.

"More in" on the product page (2026-12-23): now the shop card in the sideways row
(mockup option A), arrows and See all as cells split by 2px. Notify me lost its
border. The See all card at the end of that row now shows only where there are
no arrows (under 768px). Recently viewed is a photo tile instead (picked from
six mockups): the label lies on the photo 4px in, with room for two lines of
name at 14px. It is sold out only when every size is.
At 16rem and under the card button is the icon alone, so the old price stays:
shop grid cards run 241 to 251px wide.

Later the same day: Recently viewed tiles are 280px wide, matching "More in",
and the arrows are the rightmost control in both rows. Every "Sold Out" badge on
a photo is the brown and every "% Off" badge the fig-leaf green, as on the cards.
Quick view's notify form lives in the footer, where Add to Cart sits. On a sold
out size (with others to buy) the footer shows "Notify me when it's back" at Add
to Cart's size, and the field opens on tap, so picking sizes moves nothing. With
nothing to buy the field starts open. "View full details" stays under it.
(An always-open form was tried first: built around a single item, it reshaped the
footer on every size tap.)
