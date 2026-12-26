// src/lib/product/gallery.ts
//
// Quick view's image gallery: previous/next arrows, touch swipe and arrow keys,
// layered over its thumbnail strip. (The product page stacks its photos
// instead; see photoStack.ts.)
//
// The thumbnail strip stays the single source of truth for "which images
// exist and which is showing" (the selected thumb is the current image).
// QuickView keeps it out of sight and shows a photo count instead.
// QuickView rebuilds that strip when the selected variant has its own image
// set, and a MutationObserver here picks the change up, so the two never need
// to call each other.

const SWIPE_MIN_PX = 40;
// How much more horizontal than vertical a gesture must be to count as a swipe
const SWIPE_DOMINANCE = 1.5;

const THUMB_ACTIVE = ['border-(--ui-button-border)', 'opacity-100'];
const THUMB_INACTIVE = ['border-(--border-secondary)', 'opacity-60'];

/** Which elements a gallery drives, and how it swaps the hero image. */
export interface GalleryConfig {
  containerId: string;
  heroId: string;
  stripId: string;
  /** Class on each thumbnail button in the strip (no leading dot) */
  thumbClass: string;
  prevId: string;
  nextId: string;
  /** Live region that announces "Image n of m" */
  statusId: string;
  /** Swap the hero to `url` */
  showImage: (hero: HTMLImageElement, url: string) => void;
}

/**
 * Wire up a gallery. Returns a cleanup function that detaches everything (call
 * it before the DOM is swapped out).
 */
export function initGallery(config: GalleryConfig): () => void {
  const abort = new AbortController();
  const { signal } = abort;

  const byId = <T extends HTMLElement>(id: string) =>
    document.getElementById(id) as T | null;

  const container = byId(config.containerId);
  const strip = byId(config.stripId);
  const prevBtn = byId<HTMLButtonElement>(config.prevId);
  const nextBtn = byId<HTMLButtonElement>(config.nextId);
  const status = byId(config.statusId);
  const hero = () => byId<HTMLImageElement>(config.heroId);

  if (!container || !hero()) return () => {};

  const thumbSelector = `.${config.thumbClass}`;
  const thumbs = (): HTMLButtonElement[] =>
    Array.from(strip?.querySelectorAll<HTMLButtonElement>(thumbSelector) ?? []);

  // The strip is only "live" while it is shown with more than one thumb. pdpUI
  // can leave stale thumbs in a hidden strip, which must not count.
  const inGalleryMode = () =>
    !!strip && !strip.classList.contains('hidden') && thumbs().length > 1;

  /** Source URLs of every image in the strip (none if it is not live). */
  function images(): string[] {
    if (!inGalleryMode()) return [];
    return thumbs()
      .map((t) => t.dataset.gallerySrc)
      .filter((s): s is string => !!s);
  }

  function currentIndex(): number {
    if (!inGalleryMode()) return 0;
    const i = thumbs().findIndex(
      (t) => t.getAttribute('aria-pressed') === 'true'
    );
    return i === -1 ? 0 : i;
  }

  const announce = (message: string) => {
    if (status) status.textContent = message;
  };

  /** Show/hide controls to match how many images there are right now. */
  function refresh(): void {
    const many = images().length > 1;
    for (const btn of [prevBtn, nextBtn]) {
      btn?.classList.toggle('hidden', !many);
    }
  }

  /** Make `index` (wrapping at the ends) the current image. */
  function showImage(index: number): void {
    const list = images();
    const main = hero();
    if (!list.length || !main) return;

    const n = list.length;
    const i = ((index % n) + n) % n;

    if (inGalleryMode()) {
      thumbs().forEach((t, ti) => {
        const active = ti === i;
        t.classList.remove(...(active ? THUMB_INACTIVE : THUMB_ACTIVE));
        t.classList.add(...(active ? THUMB_ACTIVE : THUMB_INACTIVE));
        t.setAttribute('aria-pressed', String(active));
        if (active) t.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
      });
    }

    config.showImage(main, list[i]);

    if (n > 1) announce(`Image ${i + 1} of ${n}`);
  }

  const step = (by: number) => showImage(currentIndex() + by);

  // --- thumbnails ---------------------------------------------------------
  strip?.addEventListener(
    'click',
    (e) => {
      const thumb = (e.target as Element).closest<HTMLButtonElement>(
        thumbSelector
      );
      if (!thumb) return;
      const i = thumbs().indexOf(thumb);
      if (i !== -1) showImage(i);
    },
    { signal }
  );

  // --- arrows -------------------------------------------------------------
  prevBtn?.addEventListener('click', () => step(-1), { signal });
  nextBtn?.addEventListener('click', () => step(1), { signal });

  const arrowKeys = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    if (images().length < 2) return;
    e.preventDefault();
    step(e.key === 'ArrowRight' ? 1 : -1);
  };
  container.addEventListener('keydown', arrowKeys, { signal });

  // --- swipe (touch/pen only; a mouse drag shouldn't change the image) -----
  let startX = 0;
  let startY = 0;
  let tracking = false;

  container.addEventListener(
    'pointerdown',
    (e) => {
      if (e.pointerType === 'mouse') return;
      if ((e.target as Element).closest('button')) return;
      tracking = true;
      startX = e.clientX;
      startY = e.clientY;
    },
    { signal }
  );
  container.addEventListener(
    'pointerup',
    (e) => {
      if (!tracking) return;
      tracking = false;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (
        Math.abs(dx) >= SWIPE_MIN_PX &&
        Math.abs(dx) > Math.abs(dy) * SWIPE_DOMINANCE &&
        images().length > 1
      ) {
        step(dx < 0 ? 1 : -1);
      }
    },
    { signal }
  );
  container.addEventListener('pointercancel', () => (tracking = false), {
    signal,
  });

  // --- keep controls in step when QuickView rebuilds or hides the strip --------
  const observer = new MutationObserver(refresh);
  if (strip) {
    observer.observe(strip, {
      childList: true,
      attributes: true,
      attributeFilter: ['class'],
    });
  }

  refresh();

  return () => {
    abort.abort();
    observer.disconnect();
  };
}
