// src/lib/product/pdpUI.ts
import {
  getButtonText,
  isButtonDisabled,
  getDefaultQuantity,
  getMaxQuantity,
  isQuantityInputDisabled,
  ProductAvailabilityState,
  type ProductAvailabilityInfo,
  type ProductVariation,
  type SaleInfo,
} from '@/lib/square/types';
import { MoneyUtils } from '@/lib/square/money';
import { heroAlt } from '@/lib/square/variationImages';
import { PHOTO_BADGE_CLASS, renderPhotos } from './photoStack';
import {
  toNetlifyImageCDN,
  IMAGE_CDN_PREFIX,
} from '@/lib/image/netlifyImageCDN';

export interface ElementIds {
  priceDisplay?: string;
  originalPriceDisplay?: string;
  unitDisplay?: string;
  quantityInput?: string;
  addToCartButton?: string;
  decreaseButton?: string;
  increaseButton?: string;
  productImage?: string;
  /** Where the sold-out and sale badges go; null for none (QuickView). */
  imageContainer?: string | null;
  remainingCount?: string;
  cartQuantity?: string;
  /** The "On Sale" cell; null where there is none. */
  saleFlag?: string | null;
  liveStatus?: string;
  /**
   * The quantity stepper, shown only when there is more than one to buy.
   * Defaults to the PDP's 'quantity-stepper'; QuickView passes its own.
   */
  stepper?: string;
  /**
   * Wrapper around the whole quantity block, hidden while sold out. Defaults
   * to 'quantity-section'; pass null to leave it alone (QuickView manages its
   * own quantity section, and this id may belong to a PDP behind the modal).
   */
  quantitySection?: string | null;
  /**
   * CSS selector for the element that contains this manager's attribute chips.
   * Defaults to the PDP's '.product-info'. QuickView is mounted on every page,
   * so on a product page there are two sets of `[data-attribute-type]` chips;
   * each manager must only touch its own.
   */
  attributeRoot?: string;
  /** Give chips the PDP's `attribute-button` marker class (default true). */
  attributeChipMarker?: boolean;
}

const ANNOUNCE_DEBOUNCE_MS = 250;

const HERO_SRCSET_WIDTHS = [320, 640, 768, 1024, 1280];

// Variant chips: one definition for the product page's server render, the
// manager's updates, and QuickView, so a fix to one reaches all three (plans
// 183, 224). A sold-out chip wins the cascade outright (`!important` on the text
// colour) and a selected sold-out chip shows a ring rather than the low-contrast
// selected fill.
//
// `attribute-button` is a marker, not styling: the PDP's event wiring selects on
// it (and so do the e2e specs), which is also how a PDP's chips are told apart
// from QuickView's when QuickView opens on a product page. Only the PDP's own
// chips carry it; QuickView passes `withMarker: false`.
export function attributeChipClass(
  isAvailable: boolean,
  isSelected: boolean,
  withMarker = true,
  isElsewhere = false
): string {
  if (!withMarker) {
    return [
      `${QUICK_VIEW_CELL_CLASS} cursor-pointer relative inline-flex items-center justify-center`,
      cellState(isAvailable, isSelected, isElsewhere),
    ].join(' ');
  }
  return [
    `${PDP_CELL_CLASS} attribute-button cursor-pointer relative inline-flex items-center justify-center`,
    cellState(isAvailable, isSelected, isElsewhere),
  ].join(' ');
}

/**
 * The product page's buttons for variations with no structured attributes:
 * the chip look, without the marker the chips' event wiring selects on.
 */
export function variationChipClass(
  isAvailable: boolean,
  isSelected: boolean
): string {
  return [
    `${PDP_CELL_CLASS} cursor-pointer inline-flex items-center justify-center`,
    cellState(isAvailable, isSelected),
  ].join(' ');
}

// The product page's choices are cells that share their row, so a row ends where
// the Add to Cart button does however many sizes there are
const PDP_CELL_CLASS =
  'min-w-min min-h-13 grow basis-11 whitespace-nowrap px-2 py-2 rounded-sm';

// QuickView's cells are denser: 36px with a mouse, 44px for fingers
const QUICK_VIEW_CELL_CLASS =
  'min-w-min min-h-9 grow basis-9 pointer-coarse:min-h-11 pointer-coarse:basis-11 whitespace-nowrap px-2 rounded-sm text-[13px]';

// Struck through means sold out. Hatched alone means it can be bought, but not
// with the other choice as it stands.
function cellState(
  isAvailable: boolean,
  isSelected: boolean,
  isElsewhere = false
): string {
  const fill = 'bg-(--surface-tertiary) text-(--content-body)';
  if (!isAvailable) {
    const out = 'pdp-cell-out text-(--content-meta)! line-through';
    return isSelected
      ? `${out} ring-2 ring-inset ring-(--ui-variant-selected-border)`
      : out;
  }
  if (isSelected)
    return 'bg-(--ui-variant-selected-surface) text-(--ui-variant-selected-text) font-semibold';
  return isElsewhere
    ? 'pdp-cell-out text-(--content-body) hover:brightness-95'
    : `${fill} hover:brightness-110`;
}

// An attribute with a single value is shown as a non-interactive span: this one
// on the product page, ATTRIBUTE_VALUE_SPAN_CLASS in QuickView.
export const PDP_VALUE_SPAN_CLASS =
  'pdp-fill text-(--content-heading) font-semibold cursor-default';

export const ATTRIBUTE_VALUE_SPAN_CLASS =
  'flex flex-1 items-center min-h-9 pointer-coarse:min-h-11 px-2.5 text-[13px] bg-(--surface-secondary) text-(--content-heading) font-semibold cursor-default';

/** The count beside the quantity, on the page and in QuickView. */
export function stockText(remaining: number): string {
  return remaining === 1 ? 'Last one' : `${remaining} available`;
}

function buildHeroSrcSet(imageUrl: string): string {
  // Same widths and quality as the server render (generateResponsiveSrcSet in
  // product/[id].astro). The server also adds fm=avif; a variant swap lets the
  // browser negotiate the format instead.
  return HERO_SRCSET_WIDTHS.map(
    (size) =>
      `${toNetlifyImageCDN(imageUrl, size, { height: size, quality: 85 })} ${size}w`
  ).join(', ');
}

/**
 * The original (Square/WordPress) URL behind a hero src: unwraps the
 * `url` param of an image CDN proxy URL, otherwise returns src as-is.
 */
export function sourceImageUrl(src: string | null): string | null {
  if (!src) return null;
  try {
    const parsed = new URL(src, window.location.href);
    return parsed.pathname === IMAGE_CDN_PREFIX
      ? parsed.searchParams.get('url')
      : src;
  } catch {
    return src;
  }
}

/**
 * Point the hero <img> at a new image.
 *
 * The SSR hero is a <picture> with AVIF/WebP <source> elements. A matching
 * <source> outranks the <img>'s own src/srcset, so changing only the <img>
 * leaves the original image on screen in any browser that supports AVIF or
 * WebP. Drop the stale <source>s first; the <img> srcset goes through the
 * Netlify Image CDN, which negotiates AVIF/WebP from the Accept header, so
 * the format optimization is preserved.
 *
 * Used by every path that swaps the hero: variant change, photo rebuild,
 * and gallery arrows.
 */
export function setHeroImage(img: HTMLImageElement, imageUrl: string): void {
  if (!img || !imageUrl) return;

  // Remember the original URL on the element. `src` can't be trusted to hold
  // it: it is usually an image-CDN proxy URL, and a load error swaps it for
  // the logo placeholder. The photo zoom reads this instead.
  img.dataset.heroSrc = imageUrl;

  // The controller re-applies the already-selected variant's image on init.
  // Leave the SSR markup alone in that case: it keeps the AVIF/WebP sources
  // and the exact URL the LCP preload fetched, so nothing is re-downloaded.
  if (sourceImageUrl(img.getAttribute('src')) === imageUrl) return;

  const picture = img.closest('picture');
  picture?.querySelectorAll('source').forEach((source) => source.remove());

  // Only route through the image CDN when the hero was already optimized
  // (SSR gave it a srcset or a <picture>) and the URL is remote. Otherwise
  // clear srcset so a stale one can't override the new src.
  const optimize =
    /^https?:/.test(imageUrl) && (img.hasAttribute('srcset') || !!picture);

  img.src = imageUrl;
  if (optimize) {
    img.setAttribute('srcset', buildHeroSrcSet(imageUrl));
  } else {
    img.removeAttribute('srcset');
  }
}

/**
 * Replace an element's contents with `text`, preceded by a visually hidden
 * `label` for screen readers (aria-label is not reliably announced on
 * role-less elements like <p> and <div>). Clears any previous label, so a
 * sale-to-regular variant switch doesn't leave a stale one behind.
 */
function setLabeledText(el: HTMLElement, text: string, label?: string): void {
  el.replaceChildren();
  if (label) {
    const hidden = document.createElement('span');
    hidden.className = 'sr-only';
    hidden.textContent = `${label} `;
    el.appendChild(hidden);
  }
  el.appendChild(document.createTextNode(text));
}

export class PDPUIManager {
  private elements: {
    priceDisplay?: HTMLElement;
    originalPriceDisplay?: HTMLElement;
    unitDisplay?: HTMLElement;
    quantityInput?: HTMLInputElement;
    addToCartButton?: HTMLButtonElement;
    decreaseButton?: HTMLButtonElement;
    increaseButton?: HTMLButtonElement;
    productImage?: HTMLImageElement;
    imageContainer?: HTMLElement;
    remainingCount?: HTMLElement;
    cartQuantity?: HTMLElement;
    saleFlag?: HTMLElement;
    liveStatus?: HTMLElement;
    quantitySection?: HTMLElement;
  } = {};

  private announceTimer?: ReturnType<typeof setTimeout>;

  private elementIds?: ElementIds; // Store for re-caching
  private attributeRoot: string;
  private attributeChipMarker: boolean;

  constructor(elementIds?: ElementIds) {
    this.elementIds = elementIds;
    this.attributeRoot = elementIds?.attributeRoot ?? '.product-info';
    this.attributeChipMarker = elementIds?.attributeChipMarker ?? true;
    this.cacheElements(elementIds);
  }

  private cacheElements(customIds?: ElementIds): void {
    const ids = {
      priceDisplay: customIds?.priceDisplay || 'price-display',
      originalPriceDisplay:
        customIds?.originalPriceDisplay || 'original-price-display',
      unitDisplay: customIds?.unitDisplay || 'unit-display',
      quantityInput: customIds?.quantityInput || 'quantity-input',
      addToCartButton: customIds?.addToCartButton || 'add-to-cart-button',
      decreaseButton: customIds?.decreaseButton || 'decrease-quantity',
      increaseButton: customIds?.increaseButton || 'increase-quantity',
      productImage: customIds?.productImage || 'product-image',
      imageContainer:
        customIds?.imageContainer === null
          ? null
          : customIds?.imageContainer || 'product-image-container',
      remainingCount: customIds?.remainingCount || 'remaining-count',
      cartQuantity: customIds?.cartQuantity || 'cart-quantity',
      saleFlag:
        customIds?.saleFlag === null
          ? null
          : customIds?.saleFlag || 'sale-flag',
      liveStatus: customIds?.liveStatus || 'pdp-live-status',
      quantitySection:
        customIds?.quantitySection === undefined
          ? 'quantity-section'
          : customIds.quantitySection,
    };

    const productImage = document.getElementById(
      ids.productImage
    ) as HTMLImageElement;
    const imageContainer =
      ids.imageContainer && document.getElementById(ids.imageContainer);

    this.elements = {
      priceDisplay: document.getElementById(ids.priceDisplay) || undefined,
      originalPriceDisplay:
        document.getElementById(ids.originalPriceDisplay) || undefined,
      unitDisplay: document.getElementById(ids.unitDisplay) || undefined,
      quantityInput:
        (document.getElementById(ids.quantityInput) as HTMLInputElement) ||
        undefined,
      addToCartButton:
        (document.getElementById(ids.addToCartButton) as HTMLButtonElement) ||
        undefined,
      decreaseButton:
        (document.getElementById(ids.decreaseButton) as HTMLButtonElement) ||
        undefined,
      increaseButton:
        (document.getElementById(ids.increaseButton) as HTMLButtonElement) ||
        undefined,
      productImage: productImage || undefined,
      imageContainer: imageContainer || undefined,
      remainingCount: document.getElementById(ids.remainingCount) || undefined,
      cartQuantity: document.getElementById(ids.cartQuantity) || undefined,
      saleFlag:
        (ids.saleFlag && document.getElementById(ids.saleFlag)) || undefined,
      liveStatus: document.getElementById(ids.liveStatus) || undefined,
      quantitySection: ids.quantitySection
        ? document.getElementById(ids.quantitySection) || undefined
        : undefined,
    };
  }

  /**
   * Write a message into the PDP's dedicated live region for screen readers.
   * Debounced so rapid selection changes announce only the final state.
   */
  announce(message: string): void {
    if (this.announceTimer) clearTimeout(this.announceTimer);
    this.announceTimer = setTimeout(() => {
      this.announceTimer = undefined;
      const liveStatus =
        this.elements.liveStatus ||
        document.getElementById('pdp-live-status') ||
        undefined;
      if (liveStatus) liveStatus.textContent = message;
    }, ANNOUNCE_DEBOUNCE_MS);
  }

  /**
   * Announce the result of a user-driven variant change as
   * "<selected values>, <price>, <state>". Not called on initial render.
   */
  announceVariantChange(details: {
    label: string;
    price: number;
    info: ProductAvailabilityInfo;
  }): void {
    const { label, price, info } = details;
    let state: string;
    switch (info.state) {
      case ProductAvailabilityState.OUT_OF_STOCK:
        state = 'out of stock';
        break;
      case ProductAvailabilityState.ALL_IN_CART:
        state = 'all in cart';
        break;
      default:
        state = `in stock, ${info.remaining} available`;
    }
    const parts = [
      label,
      MoneyUtils.format(MoneyUtils.fromFloat(price)),
      state,
    ].filter(Boolean);
    this.announce(parts.join(', '));
  }

  updateAvailabilityDisplay(
    info: ProductAvailabilityInfo,
    saleInfo?: SaleInfo,
    isGiftCard?: boolean,
    options?: { keepQuantity?: boolean; showCount?: boolean }
  ): void {
    this.updateQuantityControls(info, isGiftCard, options);
    this.updateAddToCartButton(info);
    this.updateImageOverlay(info, saleInfo);
    this.updateInventoryDisplay(info, isGiftCard, options?.showCount);
    // With no count, no sale and nothing in the cart, the row is only a label
    if (options?.showCount === false && !saleInfo && info.inCart === 0) {
      this.elements.quantitySection?.classList.add('hidden');
    }
  }

  /**
   * @param options.keepQuantity Redraw for the variation already on screen
   *   (a stock re-check), not for a newly picked one: keep the quantity the
   *   shopper chose, lowered to what is left if stock dropped below it.
   *   Without it the quantity goes back to the default.
   */
  updateQuantityControls(
    info: ProductAvailabilityInfo,
    isGiftCard?: boolean,
    options?: { keepQuantity?: boolean }
  ): void {
    // Re-cache elements in case they were cloned/replaced
    this.cacheElements(this.elementIds); // Use stored IDs

    // The stock row is always in the DOM; show it unless the variation is sold
    // out, or it is a gift card, which has no count. Done before the input
    // guard so it also applies on pages without a stepper.
    this.elements.quantitySection?.classList.toggle(
      'hidden',
      info.state === ProductAvailabilityState.OUT_OF_STOCK ||
        Boolean(isGiftCard)
    );

    const { quantityInput, decreaseButton, increaseButton } = this.elements;
    if (!quantityInput) return;

    // Gift cards: always available, qty capped at 10, stepper always visible
    const effectiveMax = isGiftCard ? 10 : getMaxQuantity(info);
    const defaultQty = isGiftCard ? 1 : getDefaultQuantity(info.state);
    const isDisabled = isGiftCard ? false : isQuantityInputDisabled(info.state);

    let quantity = defaultQty;
    if (options?.keepQuantity && !isDisabled) {
      const chosen = parseInt(quantityInput.value, 10);
      if (chosen >= 1) quantity = Math.min(chosen, effectiveMax);
    }

    quantityInput.value = quantity.toString();
    quantityInput.max = effectiveMax.toString();
    quantityInput.disabled = isDisabled;

    if (decreaseButton) {
      decreaseButton.disabled = isDisabled || quantity <= 1;
    }
    if (increaseButton) {
      increaseButton.disabled = isDisabled || quantity >= effectiveMax;
    }

    // Show stepper: always for gift cards, otherwise only when >1 unit available
    const stepper = document.getElementById(
      this.elementIds?.stepper ?? 'quantity-stepper'
    );
    if (stepper) {
      const showStepper =
        isGiftCard ||
        (info.state === ProductAvailabilityState.AVAILABLE && effectiveMax > 1);
      stepper.classList.toggle('hidden', !showStepper);
    }
  }

  updateAddToCartButton(info: ProductAvailabilityInfo): void {
    const { addToCartButton } = this.elements;
    if (!addToCartButton) return;

    addToCartButton.textContent = getButtonText(info.state);
    // CSS pseudo-classes in Button.astro handle opacity/cursor from the disabled attribute alone
    addToCartButton.disabled = isButtonDisabled(info.state);
  }

  updateImageOverlay(info: ProductAvailabilityInfo, saleInfo?: SaleInfo): void {
    const { imageContainer, productImage } = this.elements;

    if (!imageContainer) return;

    const existingOverlay = imageContainer.querySelector('[data-overlay]');
    if (existingOverlay) existingOverlay.remove();

    if (info.state === ProductAvailabilityState.OUT_OF_STOCK) {
      const overlay = document.createElement('div');
      overlay.setAttribute('data-overlay', 'stock');
      overlay.className = `${PHOTO_BADGE_CLASS} bg-elco-black-pearl-600 text-elco-beeswax-100`;
      overlay.textContent = getButtonText(info.state);
      imageContainer.appendChild(overlay);

      if (productImage) productImage.classList.add('opacity-75');
    } else if (saleInfo) {
      const discountPercent = saleInfo.discountPercent;
      const overlay = document.createElement('div');
      overlay.setAttribute('data-overlay', 'sale');
      overlay.className = `${PHOTO_BADGE_CLASS} bg-elco-fig-leaf-600 text-elco-beeswax-100`;
      overlay.textContent = `${discountPercent}% Off`;
      imageContainer.appendChild(overlay);

      if (productImage) productImage.classList.remove('opacity-75');
    } else {
      if (productImage) productImage.classList.remove('opacity-75');
    }
  }

  updateInventoryDisplay(
    info: ProductAvailabilityInfo,
    isGiftCard?: boolean,
    showCount = true
  ): void {
    const { remainingCount, cartQuantity } = this.elements;
    const allInCart = !isGiftCard && info.remaining === 0 && info.inCart > 0;

    if (remainingCount) {
      // Gift cards have no meaningful stock count. "All in your cart" is not a
      // count, and explains the button, so it shows either way.
      if (isGiftCard || (!showCount && !allInCart)) {
        remainingCount.classList.add('hidden');
      } else {
        remainingCount.classList.remove('hidden');
        remainingCount.textContent = allInCart
          ? 'All in your cart'
          : stockText(info.remaining);
      }
    }

    if (cartQuantity) {
      if (info.inCart > 0 && !allInCart) {
        cartQuantity.textContent = `(${info.inCart} in cart)`;
        cartQuantity.classList.remove('hidden');
      } else {
        cartQuantity.classList.add('hidden');
      }
    }
  }

  updatePriceDisplay(
    price: number,
    options?: { unit?: string; saleInfo?: SaleInfo }
  ): void {
    const { priceDisplay, originalPriceDisplay, unitDisplay } = this.elements;
    if (!priceDisplay) return;

    const saleInfo = options?.saleInfo;
    const unit = options?.unit;
    this.elements.saleFlag?.classList.toggle('hidden', !saleInfo);

    if (saleInfo) {
      // Show original price with strikethrough
      if (originalPriceDisplay) {
        setLabeledText(
          originalPriceDisplay,
          MoneyUtils.format(MoneyUtils.fromFloat(saleInfo.originalPrice)),
          'Regular price'
        );
        originalPriceDisplay.classList.remove('hidden');
      }
      // Show sale price
      setLabeledText(
        priceDisplay,
        MoneyUtils.format(MoneyUtils.fromFloat(saleInfo.salePrice)),
        'Sale price'
      );
    } else {
      // Regular price display: a lone price needs no label
      setLabeledText(
        priceDisplay,
        MoneyUtils.format(MoneyUtils.fromFloat(price))
      );

      // Hide original price if shown
      if (originalPriceDisplay) {
        originalPriceDisplay.replaceChildren();
        originalPriceDisplay.classList.add('hidden');
      }
    }

    // textContent above removes all children of priceDisplay, including the
    // #unit-display span that SSR rendered as a child. Re-attach it so the
    // visibility toggle below operates on an in-DOM element.
    if (unitDisplay) {
      priceDisplay.appendChild(unitDisplay);
    }

    // Handle unit display
    if (unit && unitDisplay) {
      unitDisplay.textContent = unit;
      unitDisplay.classList.remove('hidden');
    } else if (unitDisplay) {
      unitDisplay.classList.add('hidden');
    }
  }

  updateProductImage(imageUrl: string): void {
    const { productImage } = this.elements;

    if (!productImage || !imageUrl) return;

    setHeroImage(productImage, imageUrl);
  }

  /**
   * Keep the hero's alt text in step with the selected variation (see
   * heroAlt). The base alt comes from data-base-alt on the image; a hero
   * without one is left alone.
   */
  updateProductImageAlt(variation: Pick<ProductVariation, 'attributes'>): void {
    const { productImage } = this.elements;
    const base = productImage?.dataset.baseAlt;
    if (!productImage || !base) return;

    productImage.alt = heroAlt(base, variation);
  }

  updateButtonProductData(productData: unknown): void {
    const { addToCartButton } = this.elements;
    if (addToCartButton) {
      addToCartButton.dataset.product = JSON.stringify(productData);
    }
  }

  updateAttributeButtonStates(
    availableAttributes: Record<string, string[]>,
    selectedAttributes: Record<string, string>,
    canAddToCartFn: (attributeType: string, value: string) => boolean,
    isElsewhereFn: (attributeType: string, value: string) => boolean = () =>
      false
  ): void {
    const root = document.querySelector(this.attributeRoot);
    if (!root) return;

    Object.keys(availableAttributes).forEach((attributeType) => {
      const buttons = root.querySelectorAll(
        `[data-attribute-type="${attributeType}"]`
      );

      buttons.forEach((button) => {
        const btn = button as HTMLButtonElement;
        const value = btn.dataset.attributeValue;
        if (!value) return;

        const isAvailable = canAddToCartFn(attributeType, value);
        const isSelected = selectedAttributes[attributeType] === value;
        const isElsewhere = isElsewhereFn(attributeType, value);

        btn.className = attributeChipClass(
          isAvailable,
          isSelected,
          this.attributeChipMarker,
          isElsewhere
        );

        if (!isAvailable) {
          btn.setAttribute('aria-label', `${value} — out of stock`);
        } else if (isElsewhere && !isSelected) {
          const others = Object.entries(selectedAttributes)
            .filter(([type]) => type !== attributeType)
            .map(([, other]) => other)
            .join(' ');
          btn.setAttribute('aria-label', `${value} — not offered in ${others}`);
        } else {
          btn.removeAttribute('aria-label');
        }
        btn.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
      });
    });
  }

  updateVariationButtonStates(
    variationButtons: NodeListOf<Element>,
    selectedVariationId: string
  ): void {
    variationButtons.forEach((button) => {
      const btn = button as HTMLButtonElement;
      btn.className = variationChipClass(
        btn.dataset.inStock !== 'false',
        btn.dataset.variationId === selectedVariationId
      );
    });
  }

  /**
   * Show the selected variation's photos: the first in the hero, the rest
   * stacked after it. One image or none leaves only the hero.
   */
  updatePhotoStack(images?: string[]): void {
    const { productImage } = this.elements;
    if (productImage && images?.[0]) setHeroImage(productImage, images[0]);

    const stack = document.getElementById('photo-stack');
    if (!stack) return;

    // Fewer photos make the row shorter, which would push the sticky panel,
    // and the chip just clicked, off the screen. Scroll by what it moved.
    const info = document.querySelector('.product-info');
    const before = info?.getBoundingClientRect().top ?? 0;
    renderPhotos(stack, images, productImage?.alt ?? '');
    const moved = (info?.getBoundingClientRect().top ?? 0) - before;
    if (moved) window.scrollBy({ top: moved, behavior: 'instant' });
  }

  resetQuantityToOne(): void {
    const { quantityInput } = this.elements;
    if (quantityInput) {
      quantityInput.value = '1';
    }
  }

  getQuantityValue(): number {
    const { quantityInput } = this.elements;
    return quantityInput ? parseInt(quantityInput.value, 10) || 1 : 1;
  }

  setButtonText(text: string): void {
    const { addToCartButton } = this.elements;
    if (addToCartButton) {
      addToCartButton.textContent = text;
    }
  }

  refreshElements(elementIds?: ElementIds): void {
    // Re-cache elements after DOM changes
    this.cacheElements(elementIds);
  }
}
