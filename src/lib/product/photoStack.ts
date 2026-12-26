// src/lib/product/photoStack.ts
//
// The product page's photos: every image of the selected variation, one after
// another (a swipe row on phones), with a zoom lightbox.
//
// The first photo is the server-rendered hero (#product-image-container), which
// pdpUI keeps in step with the selected variation and hangs the sold-out / sale
// badge on. This module only manages the photos after it, each a [data-photo]
// element carrying its original URL in data-src.
//
// The class names and icon are exported so the server render and the photos
// built here look the same.
import { toNetlifyImageCDN } from '@/lib/image/netlifyImageCDN';

const PHOTO_WIDTH = 1200;
const LIGHTBOX_WIDTH = 1600;

export const PHOTO_CLASS =
  'relative shrink-0 w-full snap-start aspect-4/3 md:aspect-square overflow-hidden bg-(--surface-secondary)';

// The Sold Out / sale badge in the other corner. As tall as the zoom button, and
// with the same 2px border, so both end on the line under the breadcrumbs.
export const PHOTO_BADGE_CLASS =
  'absolute top-0 left-0 h-12.5 grid place-items-center border-r-2 border-b-2 border-(--surface-primary) px-4 text-base font-bold';

// A square cut out of the photo's corner: the page's own 2px gap on the two
// inner sides makes it one more block of the grid.
export const ZOOM_BUTTON_CLASS =
  'hidden absolute top-0 right-0 size-12.5 grid place-items-center border-l-2 border-b-2 border-(--surface-primary) bg-(--surface-secondary) text-(--content-heading) hover:bg-(--surface-tertiary) transition-colors cursor-pointer focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--content-link)';

export const ZOOM_ICON =
  '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3M11 8v6M8 11h6"/></svg>';

function photo(url: string, alt: string): HTMLDivElement {
  const el = document.createElement('div');
  el.dataset.photo = '';
  el.dataset.src = url;
  el.className = PHOTO_CLASS;

  const img = document.createElement('img');
  img.src = toNetlifyImageCDN(url, PHOTO_WIDTH);
  img.alt = alt;
  img.loading = 'lazy';
  img.className = 'w-full h-full object-cover';

  const zoom = document.createElement('button');
  zoom.type = 'button';
  zoom.dataset.zoom = '';
  // Built by script, so the script that wires zoom is certainly running
  zoom.className = ZOOM_BUTTON_CLASS.replace('hidden ', '');
  zoom.setAttribute('aria-label', 'View larger image');
  zoom.setAttribute('aria-haspopup', 'dialog');
  zoom.innerHTML = ZOOM_ICON;

  el.append(img, zoom);
  return el;
}

/**
 * Show `images` (the selected variation's set, first one already the hero).
 * One image or none leaves just the hero. Does nothing when the photos on
 * screen are already these, so a stock refresh keeps the shopper's place.
 */
export function renderPhotos(
  stack: HTMLElement,
  images: string[] | undefined,
  alt: string
): void {
  const rest = images && images.length > 1 ? images.slice(1) : [];
  const current = Array.from(
    stack.querySelectorAll<HTMLElement>('[data-photo]')
  );

  const total = rest.length + 1;
  const altFor = (i: number) => `${alt}, image ${i + 2} of ${total}`;

  if (
    current.length === rest.length &&
    current.every((el, i) => el.dataset.src === rest[i])
  ) {
    // Same pictures, but the variation they belong to may have changed
    current.forEach((el, i) => {
      const img = el.querySelector('img');
      if (img) img.alt = altFor(i);
    });
    return;
  }

  current.forEach((el) => el.remove());
  stack.append(...rest.map((url, i) => photo(url, altFor(i))));
  stack.scrollLeft = 0;
}

/**
 * Wire zoom for every photo in the stack, including ones added later. Returns a
 * cleanup to call before the DOM is swapped out.
 */
export function initPhotoStack(stack: HTMLElement): () => void {
  const abort = new AbortController();
  const { signal } = abort;

  const byId = <T extends HTMLElement>(id: string) =>
    document.getElementById(id) as T | null;
  const dialog = byId<HTMLDialogElement>('pdp-lightbox');
  const lbImage = byId<HTMLImageElement>('pdp-lightbox-image');
  const lbCount = byId('pdp-lightbox-count');
  const lbPrev = byId<HTMLButtonElement>('pdp-lightbox-prev');
  const lbNext = byId<HTMLButtonElement>('pdp-lightbox-next');
  const lbClose = byId<HTMLButtonElement>('pdp-lightbox-close');

  if (!dialog || !lbImage) return () => {};

  const photos = () =>
    Array.from(
      stack.querySelectorAll<HTMLElement>(
        '#product-image-container, [data-photo]'
      )
    );

  /** The original URL of a photo: what the lightbox asks the CDN for. */
  function sourceOf(el: HTMLElement): string | null {
    // The hero records its original in data-hero-src: its src is a CDN URL,
    // or the logo placeholder after a load error
    return el.dataset.src ?? el.querySelector('img')?.dataset.heroSrc ?? null;
  }

  let index = 0;

  function show(to: number): void {
    const list = photos();
    const n = list.length;
    index = ((to % n) + n) % n;
    const src = sourceOf(list[index]);
    if (!src) return;

    lbImage!.src = toNetlifyImageCDN(src, LIGHTBOX_WIDTH, { quality: 85 });
    lbImage!.alt = list[index].querySelector('img')?.alt ?? '';
    for (const btn of [lbPrev, lbNext]) btn?.classList.toggle('hidden', n < 2);
    if (lbCount) lbCount.textContent = n > 1 ? `${index + 1} / ${n}` : '';
  }

  function open(at: number): void {
    if (dialog!.open) return;
    if (typeof dialog!.showModal === 'function') dialog!.showModal();
    else dialog!.setAttribute('open', '');
    show(at);
  }

  stack.addEventListener(
    'click',
    (e) => {
      const target = e.target as Element;
      // Any button on a photo other than zoom keeps its own job
      if (target.closest('button:not([data-zoom])')) return;
      const at = photos().findIndex((el) => el.contains(target));
      if (at !== -1) open(at);
    },
    { signal }
  );

  lbPrev?.addEventListener('click', () => show(index - 1), { signal });
  lbNext?.addEventListener('click', () => show(index + 1), { signal });
  lbClose?.addEventListener('click', () => dialog.close(), { signal });
  dialog.addEventListener(
    'keydown',
    (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      if (photos().length < 2) return;
      e.preventDefault();
      show(index + (e.key === 'ArrowRight' ? 1 : -1));
    },
    { signal }
  );
  // A click on the dim area around the image (the dialog or its full-size
  // wrapper) closes it; clicks on the image and buttons don't.
  dialog.addEventListener(
    'click',
    (e) => {
      const t = e.target as Element;
      if (t === dialog || t.hasAttribute('data-lightbox-backdrop'))
        dialog.close();
    },
    { signal }
  );

  // Zoom does nothing without this script, so its buttons start hidden
  stack
    .querySelectorAll('[data-zoom]')
    .forEach((btn) => btn.classList.remove('hidden'));
  stack.classList.add('cursor-zoom-in');

  return () => {
    abort.abort();
    if (dialog.open) dialog.close();
  };
}
