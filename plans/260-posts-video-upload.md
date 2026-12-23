# Posts 3 of 4: Upload his own videos

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tyler picks a clip on his phone and it plays in the post for every visitor.

**Architecture:** Our admin route signs an upload; the browser sends the file straight to Cloudinary, which converts it to H.264 MP4. The post stores only the Cloudinary public id.

**Tech Stack:** Cloudinary upload and delivery URLs, `node:crypto` (no SDK). Check parameter names against current Cloudinary docs (Context7) before coding.

**Spec:** `plans/257-post-editor-design.md`. **Requires:** plan 259.

## Global Constraints

- Free plan: 100 MB per video. Refuse larger before uploading.
- The API secret never reaches the browser.
- Without the three env vars, "Upload a clip" is hidden and everything else works.
- `media-src` must allow Cloudinary.

## Before starting (a person does this)

Create a free Cloudinary account for staging (Travis) and, for production, one Tyler owns. Set `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` on each Netlify site and in `.env`. No card is needed.

In each account, turn on **Strict transformations** (Settings > Security). Clips are uploaded as `type: private`, so Cloudinary serves the original (which can carry GPS) only to a signed URL, while the converted copies stay public at `/video/private/`. Strict mode also stops anyone asking for other copies (for example with `fl_keep_iptc`, or in another format) and spending credits; the two `eager` copies made at upload are still delivered unsigned. Cloudinary strips GPS from converted videos only in product environments created from 21 June 2026 (older ones are being moved over), so use new accounts, and after the first real upload check that the played MP4 carries no location.

## Review Focus

1. Signal drops or screen locks mid-upload: message, retry, post intact (Task 2).
2. Publish tapped while a clip is still uploading: publish says to wait (Task 2).
3. 101 MB clip: refused at once with the YouTube suggestion (Task 2).
4. Visitor arrives before conversion finishes: poster and player still appear, playable on reload (Task 3).
5. Vertical clip: not cropped or stretched (Task 3).

---

### Task 1: Signing route and URLs

**Files:** Create `src/lib/posts/cloudinary.ts`, `src/pages/api/admin/video-signature.ts`; Modify `.env.example`, `src/pages/api/admin/__tests__/auth-coverage.test.ts` (`NO_ACTIVITY` gains `video-signature.ts`); Test `src/lib/posts/__tests__/cloudinary.test.ts`.

**Interfaces — Produces:**

```ts
export function cloudinaryConfig(): { cloudName: string; apiKey: string; apiSecret: string } | null;
export function signParams(params: Record<string, string>, secret: string): string; // SHA-1 hex
export const VIDEO_TRANSFORM = 'c_limit,w_1280,h_1280/vc_h264,q_auto';
export function videoUrl(cloud: string, publicId: string): string;
export function posterUrl(cloud: string, publicId: string): string;
```

- [ ] **Step 1:** Failing tests:

```ts
expect(signParams({ timestamp: '1315060510' }, 'abcd'))
  .toBe('a21ad0f63beb4de2e5575204b79ab90bffb02c10');
expect(videoUrl('demo', 'posts/abc'))
  .toBe('https://res.cloudinary.com/demo/video/upload/c_limit,w_1280,h_1280/vc_h264,q_auto/posts/abc.mp4');
expect(posterUrl('demo', 'posts/abc'))
  .toBe('https://res.cloudinary.com/demo/video/upload/so_0,c_limit,w_1280,h_1280,q_auto/posts/abc.jpg');
```

plus: params are sorted by name and joined with `&`; route 401s signed out, 404s unconfigured, and returns `{ uploadUrl: 'https://api.cloudinary.com/v1_1/<cloud>/video/upload', fields: { api_key, timestamp, folder: 'posts', eager, eager_async: 'true', signature } }` with no secret anywhere in the body.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** Implement. Signed params are `eager` (`VIDEO_TRANSFORM` delivered as mp4, format per the docs), `eager_async`, `folder`, `timestamp`.
- [ ] **Step 4:** PASS. Commit `feat(posts): sign video uploads`.

### Task 2: Upload from the editor

**Files:** Create `src/scripts/postEditor/videoUpload.ts`; Modify the editor page, `toolbar.ts`, `extensions.ts`; Test `src/scripts/postEditor/__tests__/videoUpload.test.ts`, `e2e/posts.stub.spec.ts`.

**Interfaces — Produces:** `checkClip(file: { size: number; type: string }): string | null` (error message or null); `uploadClip(file: File, onProgress: (fraction: number) => void): Promise<{ publicId: string; width: number; height: number }>` (XHR for progress).

- [ ] **Step 1:** Failing tests: `checkClip({ size: 101 * 1024 * 1024, type: 'video/quicktime' })` → "That clip is over 100 MB. Post it on YouTube and paste the link."; non-video → "Pick a video file."; e2e with `page.route` faking the signature and Cloudinary: pick a file → progress → a video card → publish → page has `<video controls playsinline preload="none">`; a failed upload shows "Try again".
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** "+ Video" menu gains "Upload a clip" (`accept="video/*"`) above "Paste a link". The placeholder node is never saved; leaving the page during an upload warns (`beforeunload`); Publish is blocked with "Wait for the video to finish uploading."
- [ ] **Step 4:** PASS. Commit `feat(posts): upload video clips`.

### Task 3: Play it

**Files:** Create `src/components/posts/PostVideo.astro`; Modify `PostBlocks.astro`, `src/middleware.ts`, `src/lib/posts/store.ts` (`thumbUrl` falls back to `posterUrl`), `netlify.toml`.

- [ ] **Step 1:** Failing tests: CSP contains `media-src 'self' https://res.cloudinary.com`; index `thumbUrl` for a post with only a clip is its poster.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** `<video controls playsinline preload="none" poster={posterUrl} width height>` with `<source type="video/mp4">`, `max-height: 80vh`, shape from the stored size until the poster loads (an iPhone clip can be stored sideways); renders nothing if unconfigured. Posters load straight from Cloudinary, so `netlify.toml` needs no `remote_images` entry for it.
- [ ] **Step 4:** PASS. On a staging deploy preview (commit message `[preview]`): upload a real iPhone clip, play it in iPhone Safari and desktop Chrome, and check that an Instagram embed and a TikTok embed display (Instagram's iframe address is undocumented; if it does not render, stop and report). Commit `feat(posts): play uploaded videos [preview]`.
