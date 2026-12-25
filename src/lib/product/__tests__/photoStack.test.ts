/**
 * The product page's stacked photos and their zoom lightbox, in happy-dom.
 * Browser-level behavior (focus return, the dialog itself, layout) is covered
 * by e2e/pdp-gallery.stub.spec.ts.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { initPhotoStack, renderPhotos } from '../photoStack';

const A = 'https://example.com/a.jpg';
const B = 'https://example.com/b.jpg';
const C = 'https://example.com/c.jpg';

function setupDom(): void {
  document.body.innerHTML = `
    <div id="photo-stack">
      <div id="product-image-container">
        <img id="product-image" src="${A}" alt="Tee, Black" data-hero-src="${A}" />
        <button type="button" data-zoom class="hidden"></button>
      </div>
    </div>
    <dialog id="pdp-lightbox">
      <div data-lightbox-backdrop>
        <img id="pdp-lightbox-image" src="" alt="" />
        <button id="pdp-lightbox-close"></button>
        <button id="pdp-lightbox-prev" class="hidden"></button>
        <button id="pdp-lightbox-next" class="hidden"></button>
        <p id="pdp-lightbox-count"></p>
      </div>
    </dialog>
  `;
}

const $ = (id: string) => document.getElementById(id)!;
const stack = () => $('photo-stack');
const extras = () =>
  Array.from(stack().querySelectorAll<HTMLElement>('[data-photo]'));
const zooms = () =>
  Array.from(stack().querySelectorAll<HTMLButtonElement>('[data-zoom]'));
const dialog = () => $('pdp-lightbox') as HTMLDialogElement;
const shown = () => ($('pdp-lightbox-image') as HTMLImageElement).src;
const count = () => $('pdp-lightbox-count').textContent;
const hidden = (el: Element) => el.classList.contains('hidden');

beforeEach(setupDom);

describe('renderPhotos', () => {
  it('adds a photo for every image after the first', () => {
    renderPhotos(stack(), [A, B, C], 'Tee');

    expect(extras().map((el) => el.dataset.src)).toEqual([B, C]);
    expect(extras()[0].querySelector('img')!.alt).toBe('Tee, image 2 of 3');
    expect(extras()[1].querySelector('img')!.getAttribute('loading')).toBe(
      'lazy'
    );
  });

  it('leaves only the first photo for one image or none', () => {
    renderPhotos(stack(), [A, B, C], 'Tee');
    renderPhotos(stack(), [A], 'Tee');
    expect(extras()).toHaveLength(0);

    renderPhotos(stack(), [A, B], 'Tee');
    renderPhotos(stack(), undefined, 'Tee');
    expect(extras()).toHaveLength(0);
    expect($('product-image')).toBeTruthy();
  });

  it('keeps the same nodes when the images have not changed', () => {
    renderPhotos(stack(), [A, B, C], 'Tee');
    const before = extras();

    renderPhotos(stack(), [A, B, C], 'Tee');

    expect(extras()[0]).toBe(before[0]);
    expect(extras()[1]).toBe(before[1]);
  });

  it('asks the image CDN for the new photos, not the originals', () => {
    renderPhotos(stack(), [A, B], 'Tee');

    const src = extras()[0].querySelector('img')!.getAttribute('src')!;
    expect(src).toContain('/.netlify/images?');
    expect(src).toContain('w=1200');
  });
});

describe('renderPhotos on a set already shown', () => {
  it('still renames the photos after the new variation', () => {
    renderPhotos(stack(), [A, B], 'Tee, Black');
    const [kept] = extras();

    renderPhotos(stack(), [C, B], 'Tee, Gray');

    expect(extras()[0]).toBe(kept);
    expect(kept.querySelector('img')!.alt).toBe('Tee, Gray, image 2 of 2');
  });
});

describe('initPhotoStack', () => {
  let cleanup: () => void;
  beforeEach(() => {
    cleanup = initPhotoStack(stack());
  });
  afterEach(() => cleanup());

  it('shows the zoom button, with no arrows for one photo', () => {
    expect(hidden(zooms()[0])).toBe(false);

    zooms()[0].click();

    expect(dialog().open).toBe(true);
    expect(hidden($('pdp-lightbox-prev'))).toBe(true);
    expect(hidden($('pdp-lightbox-next'))).toBe(true);
    expect(count()).toBe('');
  });

  it('opens the photo whose zoom button was clicked', () => {
    renderPhotos(stack(), [A, B, C], 'Tee');

    zooms()[2].click();

    expect(shown()).toContain(encodeURIComponent(C));
    expect(count()).toBe('3 / 3');
    expect(hidden(zooms()[2])).toBe(false);
  });

  it('opens from a click on the photo itself', () => {
    renderPhotos(stack(), [A, B], 'Tee');

    extras()[0].querySelector('img')!.click();

    expect(shown()).toContain(encodeURIComponent(B));
  });

  it('steps with the arrows and arrow keys, wrapping at both ends', () => {
    renderPhotos(stack(), [A, B, C], 'Tee');
    zooms()[0].click();

    $('pdp-lightbox-prev').click();
    expect(count()).toBe('3 / 3');
    $('pdp-lightbox-next').click();
    expect(count()).toBe('1 / 3');
    dialog().dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })
    );
    expect(count()).toBe('2 / 3');
  });

  it('counts the photos that are there now, after a variant change', () => {
    renderPhotos(stack(), [A, B, C], 'Tee');
    renderPhotos(stack(), [A, B], 'Tee');

    zooms()[1].click();

    expect(count()).toBe('2 / 2');
  });

  it('closes from the close button and the backdrop, not from the image', () => {
    zooms()[0].click();
    $('pdp-lightbox-image').click();
    expect(dialog().open).toBe(true);
    $('pdp-lightbox-close').click();
    expect(dialog().open).toBe(false);

    zooms()[0].click();
    dialog().querySelector<HTMLElement>('[data-lightbox-backdrop]')!.click();
    expect(dialog().open).toBe(false);
  });

  it('closes an open lightbox and detaches on cleanup', () => {
    zooms()[0].click();

    cleanup();

    expect(dialog().open).toBe(false);
    zooms()[0].click();
    expect(dialog().open).toBe(false);
  });
});
