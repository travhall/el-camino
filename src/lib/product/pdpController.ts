// src/lib/product/pdpController.ts
import { cart } from '@/lib/cart';
import {
  isAttributeValueElsewhere,
  resolveVariationForSelection,
} from '@/lib/square/variationParser';
import { createVariantSlug } from '@/lib/square/slugUtils';
import { logError, createError, ErrorType } from '@/lib/square/errorUtils';
import type { ProductVariation } from '@/lib/square/types';
import { PDPUIManager } from './pdpUI';
import { countWorthShowing } from './stockCount';
import { PDP_BIS_IDS, resetBackInStockForm } from './backInStockForm';
import { PDPEventManager, type ProductPageData } from './pdpEvents';
import { applyFreshInventory, fetchFreshInventory } from './inventoryRefresh';

export class PDPController {
  private selectedAttributes: Record<string, string> = {};
  private currentVariation: ProductVariation | null = null;
  private uiManager: PDPUIManager;
  private eventManager: PDPEventManager;
  private cleanedUp = false;

  constructor(private productData: ProductPageData) {
    this.uiManager = new PDPUIManager();
    this.eventManager = new PDPEventManager(this.uiManager, productData, {
      onAttributeSelection: this.handleAttributeSelection.bind(this),
      onVariationSelection: this.handleVariationSelection.bind(this),
      onCartUpdate: this.handleCartUpdate.bind(this),
    });

    this.initialize();
  }

  private initialize(): void {
    // Find initial variation and set attributes
    this.currentVariation =
      this.productData.variations.find(
        (v) => v.variationId === this.productData.selectedVariationId
      ) ?? null;

    if (this.currentVariation?.attributes) {
      this.selectedAttributes = { ...this.currentVariation.attributes };
    }

    // Setup all event handlers
    this.eventManager.setupAllEventHandlers();

    // Initialize UI state
    if (this.currentVariation) {
      this.updateProductUI(this.currentVariation);
    }

    this.updateAttributeButtonStates();
  }

  private resolveVariation(
    attributeType: string,
    value: string
  ): ProductVariation | undefined {
    return resolveVariationForSelection(
      this.productData.variations,
      this.selectedAttributes,
      attributeType,
      value
    );
  }

  private updateProductUI(variation: ProductVariation): void {
    if (!variation) return;

    this.currentVariation = variation;
    this.updateVariantUrl(variation);

    const availabilityInfo = cart.getProductAvailability(
      this.productData.productId,
      variation.variationId,
      variation.quantity || 0
    );

    this.uiManager.updateAvailabilityDisplay(
      availabilityInfo,
      variation.saleInfo,
      this.productData.isGiftCard,
      { showCount: countWorthShowing(this.productData.variations) }
    );
    this.uiManager.updatePriceDisplay(variation.price, {
      unit: variation.unit,
      saleInfo: variation.saleInfo,
    });

    if (variation.image) {
      this.uiManager.updateProductImage(variation.image);
    }
    this.uiManager.updateProductImageAlt(variation);

    // Always: a variation with one image, or none of its own, must not keep the
    // previous variation's photos on screen. Unchanged sets are left alone.
    this.uiManager.updatePhotoStack(variation.images);

    // Show/hide back-in-stock form based on this variation's stock status
    const inStock = variation.inStock ?? (variation.quantity || 0) > 0;
    this.updateBisSection(variation, inStock);

    this.updateButtonProductData(variation);
  }

  private updateButtonProductData(variation: ProductVariation): void {
    const button = document.getElementById(
      'add-to-cart-button'
    ) as HTMLButtonElement;
    if (!button?.dataset.product) return;

    try {
      const productData = JSON.parse(button.dataset.product);
      productData.variationId = variation.variationId;
      productData.variationName = variation.name;
      productData.price = variation.price;
      if (variation.image) productData.image = variation.image;
      if (variation.unit) productData.unit = variation.unit;
      // Sale info belongs to a variation, like price. The button starts with the
      // initially selected variation's; keeping it after a swap leaves a stale
      // sale price on an item that is not on sale (cart.addItem only replaces it
      // when the server reports one).
      if (variation.saleInfo) {
        productData.saleInfo = variation.saleInfo;
      } else {
        delete productData.saleInfo;
      }

      this.uiManager.updateButtonProductData(productData);
    } catch (error) {
      const appError = createError(
        ErrorType.DATA_PARSING,
        'Failed to update button product data',
        {
          source: 'updateButtonProductData',
          originalError: error,
        }
      );
      logError(appError);
    }
  }

  private updateVariantUrl(selectedVariation: ProductVariation): void {
    // Update URL for variant tracking without creating history entries
    const baseUrl = window.location.pathname.split('?')[0];
    if (selectedVariation.name) {
      const variantSlug = createVariantSlug(selectedVariation.name);
      const newUrl = `${baseUrl}?variant=${variantSlug}`;
      // Use replaceState to update URL without adding history entry
      window.history.replaceState({}, '', newUrl);
    }
  }

  private updateBisSection(
    variation: ProductVariation,
    inStock: boolean
  ): void {
    const bisSection = document.getElementById('back-in-stock-section');
    if (!bisSection) return;

    if (!inStock) {
      // Read the base title stored on the element so we don't need it in productData
      const productTitle = bisSection.dataset.productTitle ?? '';
      const label = variation.name
        ? `${productTitle} — ${variation.name}`
        : productTitle;

      // Update hidden fields for the newly selected OOS variant
      const variationIdInput = document.getElementById(
        'bis-variation-id'
      ) as HTMLInputElement | null;
      const productTitleInput = document.getElementById(
        'bis-product-title'
      ) as HTMLInputElement | null;
      if (variationIdInput) variationIdInput.value = variation.variationId;
      if (productTitleInput) productTitleInput.value = label;

      // Update the inline product name span in the description
      const labelEl = document.getElementById('bis-label-product');
      if (labelEl) labelEl.textContent = label;

      // Reset form state (in case user previously submitted for a different variant)
      resetBackInStockForm(PDP_BIS_IDS);

      bisSection.classList.remove('hidden');
    } else {
      bisSection.classList.add('hidden');
    }
  }

  private handleAttributeSelection(attributeType: string, value: string): void {
    const target = this.resolveVariation(attributeType, value);
    if (!target) return; // value isn't on any variation; nothing to show

    // Adopt the target's full attribute set. When the exact combination
    // exists this equals the old selection plus the new value; when it
    // doesn't, the other attributes snap to the nearest real combination so
    // the chips, price, image, URL and back-in-stock form all describe the
    // same variation.
    const previous = this.selectedAttributes;
    this.selectedAttributes = { ...target.attributes };

    this.updateProductUI(target);
    this.updateAttributeButtonStates();

    const changedOthers = Object.keys(previous)
      .filter(
        (k) => k !== attributeType && previous[k] !== this.selectedAttributes[k]
      )
      .map((k) => previous[k]);
    this.announceSelection(
      target,
      changedOthers.length
        ? { unavailable: changedOthers, requested: value }
        : undefined
    );
  }

  private handleVariationSelection(variationId: string): void {
    const variation = this.productData.variations.find(
      (v) => v.variationId === variationId
    );
    if (variation) {
      this.updateProductUI(variation);
      this.announceSelection(variation);
    }
  }

  /**
   * Announce a user-driven selection to screen readers. Deliberately not
   * called from initialize()/handleCartUpdate() so page load and cart syncs
   * stay silent.
   */
  private announceSelection(
    variation: ProductVariation,
    snapped?: { unavailable: string[]; requested: string }
  ): void {
    const info = cart.getProductAvailability(
      this.productData.productId,
      variation.variationId,
      variation.quantity || 0
    );
    const selectedValues = Object.values(this.selectedAttributes).join(' ');
    const label = selectedValues || variation.name;

    this.uiManager.announceVariantChange({
      // When the requested combination doesn't exist, say what moved so a
      // screen-reader user isn't left wondering why another option changed.
      label: snapped
        ? `${label} (${snapped.unavailable.join(' ')} isn't offered in ${snapped.requested})`
        : label,
      price: variation.saleInfo?.salePrice ?? variation.price,
      info,
    });
  }

  private handleCartUpdate(): void {
    if (!this.currentVariation) return;

    const availabilityInfo = cart.getProductAvailability(
      this.productData.productId,
      this.currentVariation.variationId,
      this.currentVariation.quantity || 0
    );

    // The cart changed (here, in the mini cart, in another tab, or just by
    // loading from storage after the page drew), not the variation: keep the
    // quantity the shopper has chosen. Add-to-cart resets it to 1 itself
    // before calling this.
    this.uiManager.updateAvailabilityDisplay(
      availabilityInfo,
      this.currentVariation.saleInfo,
      this.productData.isGiftCard,
      {
        keepQuantity: true,
        showCount: countWorthShowing(this.productData.variations),
      }
    );
    this.updateAttributeButtonStates();
  }

  private updateAttributeButtonStates(): void {
    this.uiManager.updateAttributeButtonStates(
      this.productData.availableAttributes,
      this.selectedAttributes,
      (attributeType: string, value: string): boolean => {
        // Same resolution a click uses, so a chip is only styled as out of
        // stock when selecting it would actually land on something unbuyable.
        const target = this.resolveVariation(attributeType, value);

        return Boolean(
          target?.inStock &&
          cart.canAddToCart(
            this.productData.productId,
            target.variationId,
            target.quantity || 0
          )
        );
      },
      (attributeType: string, value: string): boolean =>
        isAttributeValueElsewhere(
          this.productData.variations,
          this.selectedAttributes,
          attributeType,
          value
        )
    );
  }

  /**
   * Re-check stock now that the page is up, and correct what the cached page
   * was rendered with. Separate from the constructor so a page opts in.
   *
   * Only stock-dependent UI is redrawn (button, count, stepper, overlay,
   * back-in-stock form, chip states), and only when something changed. It
   * deliberately doesn't go through updateProductUI: that would rebuild the
   * gallery (losing the shopper's place) and reset the back-in-stock form
   * (wiping an email they may be typing).
   */
  public async refreshInventory(): Promise<void> {
    if (this.productData.isGiftCard || this.cleanedUp) return;

    const ids = this.productData.variations.map((v) => v.variationId);
    if (ids.length === 0) return;

    const fresh = await fetchFreshInventory(ids);
    // Failed, or the shopper has navigated away while it was in flight
    if (!fresh || this.cleanedUp) return;

    const showedCount = countWorthShowing(this.productData.variations);
    const changed = applyFreshInventory(this.productData.variations, fresh);
    if (changed.length === 0) return;

    const current = this.currentVariation;
    if (current && changed.includes(current.variationId)) {
      this.refreshAvailability(current);
    } else if (showedCount !== countWorthShowing(this.productData.variations)) {
      // Another variation's stock decided whether this one's count shows
      this.handleCartUpdate();
    }
    // Any variation's stock can flip a chip's out-of-stock styling
    this.updateAttributeButtonStates();
  }

  private refreshAvailability(variation: ProductVariation): void {
    const info = cart.getProductAvailability(
      this.productData.productId,
      variation.variationId,
      variation.quantity || 0
    );
    // Same variation, fresh numbers: the shopper may already have picked a
    // quantity while this request was in flight, so don't reset it.
    this.uiManager.updateAvailabilityDisplay(
      info,
      variation.saleInfo,
      undefined,
      {
        keepQuantity: true,
        showCount: countWorthShowing(this.productData.variations),
      }
    );
    this.updateBisSection(
      variation,
      variation.inStock ?? (variation.quantity || 0) > 0
    );
  }

  public cleanup(): void {
    this.cleanedUp = true;
    this.eventManager.cleanup();
    this.currentVariation = null;
    this.selectedAttributes = {};
  }
}
