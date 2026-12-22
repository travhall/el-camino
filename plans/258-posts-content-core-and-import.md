# Posts 1 of 4: Content store, public rendering, WordPress import

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The site can render posts and legal pages from its own store, filled by a WordPress importer, switchable back and forth by one admin setting.

**Architecture:** A new `src/lib/posts/` holds types, validation and a Blobs store. `src/lib/content/source.ts` exposes the same functions as `src/lib/wordpress/api.ts` and returns the same `WordPressPost` shape, so listing components do not change; a post from our store also carries `doc`, which new Astro components render.

**Tech Stack:** Astro 7 SSR, TypeScript, Netlify Blobs, Vitest, `node-html-parser` (new, importer only).

**Spec:** `plans/257-post-editor-design.md`

## Global Constraints

- `getStore` with `consistency: 'strong'`, never `BlobCache`.
- Store the editor's JSON, never HTML. Render only known blocks.
- Link protocols: `http`, `https`, `mailto`, and relative paths starting with `/`.
- No page-only `<script is:inline>`. Every `s-maxage` header includes `durable`.
- Every handler in `src/pages/api/admin/` calls `isAdminAuthenticated` before any `await`. Route files stay flat in that folder (the coverage test does not recurse).
- Embeds are plain iframes. No third-party script.
- Existing URLs `/news/<slug>`, `/news/tag/<slug>`, `/legal/<slug>` keep working.
- Run `pnpm check`, `pnpm test:run`, `pnpm lint` before each commit.

## Review Focus

1. Blobs unreadable: listings answer with a message and `no-store`; post page answers 503, never 404; footer still renders (Tasks 4, 6).
2. Post text containing `<script>` or `"><img onerror=`: shown as text (Task 5).
3. Importing twice after an edit here: the edit survives (Task 7).
4. WordPress markup the importer does not know: listed by post, never silently dropped (Task 7).
5. Two posts with one title: second URL gets `-2` (Task 3).

---

### Task 1: Types, validation, text helpers

**Files:**
- Create: `src/lib/posts/types.ts`, `src/lib/posts/validate.ts`, `src/lib/posts/text.ts`
- Test: `src/lib/posts/__tests__/validate.test.ts`, `text.test.ts`

**Interfaces — Produces:**

```ts
export type Section = 'shop-news' | 'classic-vid';
export type EmbedProvider = 'youtube' | 'vimeo' | 'instagram' | 'tiktok';
export type Mark =
  | { type: 'bold' } | { type: 'italic' }
  | { type: 'link'; attrs: { href: string } };
export type Inline =
  | { type: 'text'; text: string; marks?: Mark[] }
  | { type: 'hardBreak' };
export type ListItem = { type: 'listItem'; content: Block[] };
export type Block =
  | { type: 'paragraph'; content?: Inline[] }
  | { type: 'heading'; attrs: { level: 2 | 3 }; content?: Inline[] }
  | { type: 'bulletList' | 'orderedList'; content: ListItem[] }
  | { type: 'blockquote'; content: Block[] }
  | { type: 'horizontalRule' }
  | { type: 'photo'; attrs: { mediaId: string; width: number; height: number; alt: string; caption: string } }
  | { type: 'embed'; attrs: { provider: EmbedProvider; id: string; hash?: string } }
  | { type: 'video'; attrs: { publicId: string; width: number; height: number } }
  | { type: 'products'; attrs: { items: { id: string; name: string }[] } };
export interface PostDoc { type: 'doc'; content: Block[] }
export interface Tag { name: string; slug: string }
export interface Cover { mediaId: string; width: number; height: number }
export interface PostContent {
  title: string; doc: PostDoc; section: Section; event: boolean;
  featured: boolean; tags: Tag[]; summary: string; cover: Cover | null;
}
export interface PostRecord {
  id: string; kind: 'post' | 'page'; slug: string | null;
  draft: PostContent; published: PostContent | null; author: string;
  publishedAt: string | null; updatedAt: string; trashedAt: string | null;
}
// validate.ts
export function parsePostContent(input: unknown):
  { ok: true; content: PostContent } | { ok: false; error: string };
// text.ts
export function docText(doc: PostDoc): string;
export function summaryOf(content: PostContent): string; // summary, else first paragraph, max 160 chars
export function productIds(doc: PostDoc): string[];
```

- [ ] **Step 1: Write failing tests**

```ts
const base = { title: 'T', section: 'shop-news', event: false, featured: false,
  tags: [], summary: '', cover: null, doc: { type: 'doc', content: [] } };
const withBlock = (b: unknown) => ({ ...base, doc: { type: 'doc', content: [b] } });
const link = (href: string) => withBlock({ type: 'paragraph', content: [
  { type: 'text', text: 'x', marks: [{ type: 'link', attrs: { href } }] } ] });

it('accepts an empty draft', () => expect(parsePostContent(base).ok).toBe(true));
it.each(['javascript:alert(1)', 'data:text/html,x', '//evil.test'])('rejects link %s',
  (h) => expect(parsePostContent(link(h)).ok).toBe(false));
it.each(['https://a.test', 'mailto:a@b.test', '/shop/all'])('accepts link %s',
  (h) => expect(parsePostContent(link(h)).ok).toBe(true));
it('rejects an unknown block', () =>
  expect(parsePostContent(withBlock({ type: 'iframe' })).ok).toBe(false));
it('rejects a heading level 1', () =>
  expect(parsePostContent(withBlock({ type: 'heading', attrs: { level: 1 } })).ok).toBe(false));
it('rejects a video id with a slash', () =>
  expect(parsePostContent(withBlock({ type: 'embed', attrs: { provider: 'youtube', id: 'a/b' } })).ok).toBe(false));
it('drops unknown attributes', () => { /* paragraph with attrs:{style:'x'} parses to no attrs */ });
it('rejects more than 2000 blocks or a 301-char title', () => { /* both ok:false */ });
```

`summaryOf`: returns `content.summary` when set; otherwise the first non-empty paragraph, cut at a word boundary to at most 160 characters.

- [ ] **Step 2:** `pnpm vitest run src/lib/posts` — expect FAIL (modules missing).
- [ ] **Step 3:** Implement. Hand-written validator that rebuilds the tree from allowed fields; no schema library. Patterns: `mediaId` `^[a-f0-9]{32}$`, `publicId` `^[\w\-/]{1,200}$` without `..`, embed `id` `^[\w-]{1,64}$`, `hash` `^[a-f0-9]{6,20}$`.
- [ ] **Step 4:** Tests PASS.
- [ ] **Step 5:** Commit `feat(posts): content types and validation`.

### Task 2: Embed links

**Files:** Create `src/lib/posts/embeds.ts`; Test `src/lib/posts/__tests__/embeds.test.ts`; Modify `src/middleware.ts` (CSP).

**Interfaces — Produces** (no server-only imports: the editor uses it too):

```ts
export function parseEmbedUrl(url: string):
  { provider: EmbedProvider; id: string; hash?: string } | null;
export function embedFrame(e: { provider: EmbedProvider; id: string; hash?: string }):
  { src: string; href: string; title: string; aspect: '16/9' | '9/16' | '4/5'; label: string };
```

| Input | Result | `src` |
|---|---|---|
| `youtu.be/ID?si=x`, `youtube.com/watch?v=ID&t=3`, `/shorts/ID`, `/embed/ID` | youtube | `https://www.youtube-nocookie.com/embed/ID` (shorts too; 16/9) |
| `vimeo.com/123`, `vimeo.com/123/abc123de`, `player.vimeo.com/video/123?h=abc123de` | vimeo, hash | `https://player.vimeo.com/video/123?h=abc123de` |
| `instagram.com/p/CODE/`, `/reel/CODE/` (query ignored) | instagram, id `p-CODE` / `reel-CODE` | `https://www.instagram.com/p/CODE/embed/` or `/reel/CODE/embed/`; 4/5 |
| `tiktok.com/@user/video/123` | tiktok | `https://www.tiktok.com/player/v1/123`; 9/16 |
| `vm.tiktok.com/x`, `youtube.com/@channel`, `instagram.com/username`, `https://evil.test/?u=youtu.be/ID` | `null` | |

- [ ] **Step 1:** Write one `it.each` per table row, asserting provider, id, hash and `embedFrame().src` exactly. Match on `new URL().hostname`, never substring.
- [ ] **Step 2:** Run; FAIL.
- [ ] **Step 3:** Implement. `label` is `View on YouTube` / `Vimeo` / `Instagram` / `TikTok`.
- [ ] **Step 4:** In `src/middleware.ts` add to `frame-src`: `https://player.vimeo.com https://www.instagram.com https://www.tiktok.com`. Add a middleware test asserting the three origins.
- [ ] **Step 5:** Tests PASS. Commit `feat(posts): parse and frame embed links`.

### Task 3: Post store

**Files:** Create `src/lib/posts/store.ts`; Test `src/lib/posts/__tests__/store.test.ts` with an in-memory fake of `@netlify/blobs` (mock style of `src/lib/email/failedEmails.test.ts`) that honors `onlyIfNew` / `onlyIfMatch` and returns `{ modified, etag }`.

**Interfaces — Produces:**

```ts
export class ContentUnavailable extends Error {}
export interface Stored { post: PostRecord; etag: string }
export interface IndexEntry {
  id: string; kind: 'post' | 'page'; slug: string; title: string; publishedAt: string;
  updatedAt: string; author: string; section: Section; event: boolean;
  featured: boolean; tags: Tag[]; summary: string; cover: Cover | null;
  text: string; thumbUrl: string | null;
}
export function createPost(input: { id?: string; kind: 'post' | 'page'; slug?: string;
  author: string; content: PostContent }): Promise<Stored | null>; // null: id exists
export function getPost(id: string): Promise<Stored | null>;
export function savePost(post: PostRecord, etag: string):
  Promise<{ ok: true; etag: string } | { ok: false; reason: 'conflict' }>;
export function publishPost(id: string, etag: string, at?: string):
  Promise<{ ok: true; etag: string; post: PostRecord } | { ok: false; reason: 'conflict' | 'missing' }>;
export function listPosts(): Promise<PostRecord[]>;
export function readIndex(): Promise<IndexEntry[]>;   // published, not trashed, newest first
export function rebuildIndex(): Promise<IndexEntry[]>;
```

Store `posts`; keys `post/<id>`, `version/<id>/<publishedISO>`, `index`.

- [ ] **Step 1:** Failing tests, one each: `createPost` twice with the same id returns `null` second time; `savePost` with a stale etag returns `conflict` and leaves the record; `publishPost` sets slug from the title via `createSlug` (`src/lib/square/slugUtils.ts`), gives a second post of the same title `<slug>-2`, keeps the slug when the title later changes, keeps `publishedAt` on republish; republish writes the previous published content under `version/`, pruned to the newest 10; index lists only published, non-trashed posts; any store error from `getPost`, `readIndex`, `listPosts` rejects with `ContentUnavailable`; a missing `index` key is rebuilt, an empty store gives `[]`.
- [ ] **Step 2:** Run; FAIL.
- [ ] **Step 3:** Implement. `publishPost` rebuilds the index from `listPosts()` after writing, so two publishes cannot lose each other's entry for long. `thumbUrl`: cover path, else first YouTube embed's `https://i.ytimg.com/vi/<id>/hqdefault.jpg`, else null.
- [ ] **Step 4:** PASS. The fake proves nothing about the real store: in `pnpm dev`, call `savePost` with a stale etag against the local Blobs server (a throwaway script or route, not committed) and confirm it is refused. If the local server ignores `onlyIfMatch`, stop and report. Commit `feat(posts): blob store with conditional writes and versions`.

### Task 4: Content source and the setting

**Files:** Create `src/lib/content/source.ts`; Modify `src/lib/wordpress/types.ts` (add `doc?: PostDoc` to `WordPressPost` and `WordPressPage`); Test `src/lib/content/__tests__/source.test.ts`.

**Interfaces — Produces:**

```ts
export type NewsSource = 'wordpress' | 'admin';
export function getNewsSource(): Promise<NewsSource>; // default 'wordpress'
export function setNewsSource(source: NewsSource): Promise<void>; // throws on failed write
export { getPosts, getPost, getNewsPagePosts, getPostsByTag, getAllTags,
  getAllCategories, getPages, getLegalPages, isFeaturedPost }; // same signatures as wordpress/api
export function toWordPressPost(entry: IndexEntry, doc?: PostDoc): WordPressPost;
```

Setting: store `site-content-settings`, key `news-source`, strong.

Mapping: `content.rendered` = `entry.text` (news search reads it); `excerpt.rendered` = summary; categories = section (`shop-news` "Shop News", `classic-vid` "Classic Vid"), plus `featured` when set; tags = entry tags plus `{slug:'event', name:'Event'}` when `event`; featured media `source_url` = `thumbUrl` with `media_details` from the cover; author `{ name, avatar_urls: {}, description: '', url: '' }`.

- [ ] **Step 1:** Failing tests: each function returns WordPress results when the setting is `wordpress` and store results when `admin`; only the newest featured post is `featuredPost`, other featured posts are in `regularPosts`; `getPost` returns `doc`; in `admin` mode a store failure makes `getNewsPagePosts`/`getPost` reject with `ContentUnavailable` while `getLegalPages` resolves `[]`; a failed read of the setting falls back to `wordpress`.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(posts): switchable content source`.

### Task 5: Render a post body

**Files:** Create `src/lib/posts/inline.ts`, `src/lib/posts/mediaPath.ts`, `src/components/posts/PostBody.astro`, `PostBlocks.astro`, `PostPhoto.astro`, `PostEmbed.astro`, `src/styles/post-body.css` (imported by `PostBody`; match the spacing and type of `WordPressBlockParser`'s `.wp-content-block` rules); Test `src/lib/posts/__tests__/inline.test.ts`.

**Interfaces — Produces:** `inlineHtml(content: Inline[] | undefined): string` (escapes text and `href`; external links get `target="_blank" rel="noopener noreferrer"`), `mediaPath(id: string): string` → `/media/<id>`, `<PostBody doc={PostDoc} />`.

- [ ] **Step 1:** Failing tests: `<script>x</script>` comes out `&lt;script&gt;`; a href containing `"` is attribute-escaped; bold+italic+link nest; `hardBreak` → `<br>`; external vs relative link attributes.
- [ ] **Step 2:** FAIL. **Step 3:** Implement `inline.ts` and the components. `PostEmbed`: `<iframe loading="lazy" allowfullscreen referrerpolicy="strict-origin-when-cross-origin" title=…>` in a box with the frame's `aspect` (max width 400px for 9/16 and 4/5), then the `label` link to `href`. `PostPhoto`: `toNetlifyImageCDN` srcset, stored width/height, `loading="lazy"`, caption in `<figcaption>`. `products` and `video` blocks render nothing until plans 259/260.
- [ ] **Step 4:** PASS. Commit `feat(posts): render post documents`.

### Task 6: Public pages use the source

**Files:**
- Create: `src/pages/media/[id].ts`, `src/lib/posts/media.ts`, `src/pages/sitemap-news.xml.ts`
- Modify: `src/pages/news/{index,[slug]}.astro`, `src/pages/news/tag/[slug].astro`, `src/pages/index.astro`, `src/pages/legal/[slug].astro`, `src/components/Footer.astro` (imports → `@/lib/content/source`); `src/lib/image/netlifyImageCDN.ts`, `src/lib/image/enhanced-optimizer.ts`; `src/lib/cache/cdnPurge.ts`; `src/lib/sitemapPages.ts`; `public/robots.txt`; `netlify.toml` (`remote_images` add `https://i\\.ytimg\\.com/.*`)
- Test: `src/lib/posts/__tests__/media.test.ts`, extend `netlifyImageCDN.test.ts`, `enhanced-optimizer.test.ts`

**Interfaces — Produces:**

```ts
export function sniffImageType(bytes: Uint8Array): 'image/jpeg' | 'image/png' | 'image/webp' | null;
export function saveImage(bytes: Uint8Array): Promise<string>; // mediaId = first 32 hex of sha256; throws on unknown type
export function readImage(id: string): Promise<{ bytes: ArrayBuffer; type: string } | null>;
export function purgePosts(): Promise<boolean>; // purgeCache({ tags: ['posts'] }), never throws
```

- [ ] **Step 1:** Failing tests: SVG and text bytes sniff to `null`; same bytes give the same id; `toNetlifyImageCDN('/media/abc', 600)` is `/.netlify/images?url=%2Fmedia%2Fabc&w=600&q=80&fit=cover`; other relative URLs are still unchanged; the optimizer treats `/media/` like a Square image.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. Media route: 404 unless id matches `^[a-f0-9]{32}$`; headers `Content-Type`, `Cache-Control: public, max-age=31536000, immutable`, `Netlify-CDN-Cache-Control: public, s-maxage=31536000, durable`, `X-Content-Type-Options: nosniff`.
- [ ] **Step 4:** Pages: `[slug].astro` renders `post.doc ? <PostBody doc={post.doc}/> : <WordPressBlockParser …/>`, returns 503 with `Cache-Control: no-store` on `ContentUnavailable` (404 only when the post is really absent), and passes `image` (absolute URL from `SITE_ORIGIN`) and `description` to `Layout`. `legal/[slug].astro` uses `page.doc` the same way and keeps its fallback text. News, tag and home catch `ContentUnavailable`, show `EmptyState` "News is unavailable right now." and set both cache headers to `no-store`; on success they add `Netlify-Cache-Tag: posts`.
- [ ] **Step 5:** `sitemap-news.xml.ts` lists post and tag URLs from `source.getPosts()`; delete `fetchAllNewsPages` from `sitemapPages.ts`; add `Sitemap: <origin>/sitemap-news.xml` to `robots.txt` beside the existing line.
- [ ] **Step 6:** `pnpm check && pnpm test:run && pnpm build`. With `pnpm dev`, `/news` and one post look as before (setting still `wordpress`); view source of a post shows `og:image`.
- [ ] **Step 7:** Commit `feat(posts): public pages read through the content source`.

### Task 7: Importer and setup page

**Files:**
- Create: `src/lib/posts/importWordPress.ts`, `src/pages/api/admin/import-wordpress.ts`, `src/pages/api/admin/news-source.ts`, `src/pages/admin/content/news-setup.astro`
- Modify: `src/lib/admin/navigation.ts` (Content → "News setup"), `package.json` (`pnpm add node-html-parser`)
- Test: `src/lib/posts/__tests__/importWordPress.test.ts`, fixtures in `__tests__/fixtures/wordpress.json`

**Interfaces — Consumes:** `createPost`, `publishPost`, `saveImage`, `parseEmbedUrl`, `parsePostContent`. **Produces:**

```ts
export function convertWordPressHtml(html: string,
  addImage: (src: string) => Promise<{ mediaId: string; width: number; height: number }>
): Promise<{ doc: PostDoc; unconverted: string[] }>;
export function importFromWordPress(fetcher?: typeof fetch):
  Promise<{ created: number; skipped: number; problems: { slug: string; reason: string }[] }>;
```

- [ ] **Step 1:** Failing tests: `p` with `strong`, `em`, `a`, `br`; `ul`/`ol`; `h2`–`h4` (h4 → level 3, h1 → 2); `blockquote`; `hr`; `figure.wp-block-embed` or bare `iframe` with a YouTube URL → embed; `img` → photo via `addImage`; `table` → `unconverted: ['table']` and its text kept as a paragraph. Import: id is `wp-<ID>`, slug, date, excerpt, tags (name and slug) and cover (from `post_thumbnail`) preserved; category `shop-news`/`news` → `shop-news`, `classic-vid` → `classic-vid`, `featured` → `featured`, tag `event` → `event`; legal pages become `kind: 'page'` with their slugs; second run returns `created: 0` and leaves an edited record unchanged; one failing post lands in `problems` and the rest import.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** Implement. Source `https://public-api.wordpress.com/rest/v1.1/sites/elcaminoskateshop.wordpress.com/posts?number=100` (and `&type=page`), fields `ID,title,date,excerpt,content,slug,post_thumbnail,author,categories,tags`; decode HTML entities in titles and excerpts. Sizes for images inside a post come from `data-orig-size`, else the `width`/`height` attributes, else 1200×800.
- [ ] **Step 4:** Routes follow `src/pages/api/admin/banner.ts` (auth first, `recordActivity`, `?saved=1`). `news-source` accepts only `wordpress|admin`, then calls `purgePosts()`.
- [ ] **Step 5:** Page: current source, "Import from WordPress" button with result counts and problem list, and a source switch with `data-confirm` ("Visitors will see the posts stored here." / "Visitors will see WordPress again.").
- [ ] **Step 6:** `pnpm check && pnpm test:run && pnpm lint`; run the import in `pnpm dev`, switch, compare `/news`, one Classic Vid post and `/legal/return-policy`, switch back.
- [ ] **Step 7:** Commit `feat(posts): import from WordPress and switch the source`.
