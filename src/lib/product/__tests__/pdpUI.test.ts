/**
 * Characterization tests for PDPUIManager (plan 142). No mocking needed —
 * PDPUIManager has no external module dependencies beyond pure helpers/types,
 * so these tests exercise real DOM via happy-dom.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  PDPUIManager,
  setHeroImage,
  attributeChipClass,
  variationChipClass,
  ATTRIBUTE_VALUE_SPAN_CLASS,
} from '../pdpUI';
import { countWorthShowing } from '../stockCount';
import {
  ProductAvailabilityState,
  type ProductAvailabilityInfo,
  type SaleInfo,
} from '@/lib/square/types';

function setupDom(): void {
  document.body.innerHTML = `
    <div id="price-display"><span id="unit-display" class="hidden"></span></div>
    <div id="original-price-display" class="hidden"></div>
    <input id="quantity-input" />
    <button id="add-to-cart-button"></button>
    <button id="decrease-quantity"></button>
    <button id="increase-quantity"></button>
    <img id="product-image" />
    <div id="photo-stack"><div id="product-image-container"></div></div>
    <div id="remaining-count"></div>
    <div id="cart-quantity"></div>
    <div id="quantity-stepper"></div>
    <p id="pdp-live-status" role="status" aria-live="polite"></p>
  `;
}

function availabilityInfo(
  overrides: Partial<ProductAvailabilityInfo> = {}
): ProductAvailabilityInfo {
  return {
    state: ProductAvailabilityState.AVAILABLE,
    totalInventory: 10,
    inCart: 0,
    remaining: 10,
    ...overrides,
  };
}

describe('PDPUIManager', () => {
  let manager: PDPUIManager;

  beforeEach(() => {
    setupDom();
    manager = new PDPUIManager();
  });

  describe('updateProductImageAlt', () => {
    it("follows the variation's color, from the image's base alt", () => {
      const img = document.getElementById('product-image') as HTMLImageElement;
      img.dataset.baseAlt = 'Test Tee';
      img.alt = 'Test Tee — Black';

      manager.updateProductImageAlt({
        attributes: { color: 'White', size: 'S' },
      });
      expect(img.alt).toBe('Test Tee — White');

      manager.updateProductImageAlt({ attributes: { size: 'M' } });
      expect(img.alt).toBe('Test Tee');
    });

    it('leaves a hero with no base alt alone', () => {
      const img = document.getElementById('product-image') as HTMLImageElement;
      img.alt = 'Something else';

      manager.updateProductImageAlt({ attributes: { color: 'White' } });

      expect(img.alt).toBe('Something else');
    });
  });

  describe('quantity section visibility', () => {
    it('hides #quantity-section for a sold-out variation and shows it again for an in-stock one', () => {
      document.body.insertAdjacentHTML(
        'beforeend',
        '<div id="quantity-section" class="hidden"></div>'
      );
      const section = document.getElementById('quantity-section')!;

      manager.updateQuantityControls(availabilityInfo({ remaining: 5 }));
      expect(section.classList.contains('hidden')).toBe(false);

      manager.updateQuantityControls(
        availabilityInfo({
          state: ProductAvailabilityState.OUT_OF_STOCK,
          remaining: 0,
        })
      );
      expect(section.classList.contains('hidden')).toBe(true);

      manager.updateQuantityControls(availabilityInfo({ remaining: 3 }));
      expect(section.classList.contains('hidden')).toBe(false);
    });

    it('leaves #quantity-section alone when constructed with quantitySection: null (QuickView)', () => {
      document.body.insertAdjacentHTML(
        'beforeend',
        '<div id="quantity-section"></div>'
      );
      const quickViewManager = new PDPUIManager({ quantitySection: null });

      quickViewManager.updateQuantityControls(
        availabilityInfo({
          state: ProductAvailabilityState.OUT_OF_STOCK,
          remaining: 0,
        })
      );

      expect(
        document
          .getElementById('quantity-section')!
          .classList.contains('hidden')
      ).toBe(false);
    });

    it('keeps the section visible when everything available is already in the cart', () => {
      document.body.insertAdjacentHTML(
        'beforeend',
        '<div id="quantity-section"></div>'
      );
      manager.updateQuantityControls(
        availabilityInfo({
          state: ProductAvailabilityState.ALL_IN_CART,
          remaining: 0,
          inCart: 5,
        })
      );
      expect(
        document
          .getElementById('quantity-section')!
          .classList.contains('hidden')
      ).toBe(false);
    });
  });

  describe('updateQuantityControls', () => {
    it('sets value/max for an in-stock product and enables increase (default quantity always starts at 1)', () => {
      manager.updateQuantityControls(availabilityInfo({ remaining: 5 }));
      const input = document.getElementById(
        'quantity-input'
      ) as HTMLInputElement;
      const decrease = document.getElementById(
        'decrease-quantity'
      ) as HTMLButtonElement;
      const increase = document.getElementById(
        'increase-quantity'
      ) as HTMLButtonElement;

      expect(input.value).toBe('1');
      expect(input.max).toBe('5');
      expect(input.disabled).toBe(false);
      // defaultQty is always 1 for AVAILABLE, so decrease starts disabled regardless of remaining
      expect(decrease.disabled).toBe(true);
      expect(increase.disabled).toBe(false);
    });

    it('disables decrease at quantity 1 and increase at max via default quantity boundaries', () => {
      manager.updateQuantityControls(availabilityInfo({ remaining: 1 }));
      const decrease = document.getElementById(
        'decrease-quantity'
      ) as HTMLButtonElement;
      const increase = document.getElementById(
        'increase-quantity'
      ) as HTMLButtonElement;

      // defaultQty (1) <= 1 -> decrease disabled; defaultQty (1) >= effectiveMax (1) -> increase disabled
      expect(decrease.disabled).toBe(true);
      expect(increase.disabled).toBe(true);
    });

    it('disables the input entirely when not AVAILABLE', () => {
      manager.updateQuantityControls(
        availabilityInfo({
          state: ProductAvailabilityState.OUT_OF_STOCK,
          remaining: 0,
          totalInventory: 0,
        })
      );
      const input = document.getElementById(
        'quantity-input'
      ) as HTMLInputElement;
      expect(input.disabled).toBe(true);
    });

    it('caps gift cards at max 10, defaults to quantity 1, and never disables the input', () => {
      manager.updateQuantityControls(
        availabilityInfo({
          state: ProductAvailabilityState.OUT_OF_STOCK,
          remaining: 0,
          totalInventory: 0,
        }),
        true
      );
      const input = document.getElementById(
        'quantity-input'
      ) as HTMLInputElement;
      expect(input.value).toBe('1');
      expect(input.max).toBe('10');
      expect(input.disabled).toBe(false);
    });

    it('shows the stepper when AVAILABLE and effectiveMax > 1', () => {
      manager.updateQuantityControls(availabilityInfo({ remaining: 5 }));
      const stepper = document.getElementById('quantity-stepper');
      expect(stepper?.classList.contains('hidden')).toBe(false);
    });

    it('hides the stepper when AVAILABLE but effectiveMax is 1', () => {
      manager.updateQuantityControls(availabilityInfo({ remaining: 1 }));
      const stepper = document.getElementById('quantity-stepper');
      expect(stepper?.classList.contains('hidden')).toBe(true);
    });

    it('always shows the stepper for gift cards', () => {
      manager.updateQuantityControls(
        availabilityInfo({
          state: ProductAvailabilityState.OUT_OF_STOCK,
          remaining: 0,
          totalInventory: 0,
        }),
        true
      );
      const stepper = document.getElementById('quantity-stepper');
      expect(stepper?.classList.contains('hidden')).toBe(false);
    });
  });

  // A stock re-check lands a moment after the page loads. By then the shopper
  // may already have picked a quantity, and a redraw must not throw it away.
  describe('updateQuantityControls keeping the chosen quantity', () => {
    const els = () => ({
      input: document.getElementById('quantity-input') as HTMLInputElement,
      decrease: document.getElementById(
        'decrease-quantity'
      ) as HTMLButtonElement,
      increase: document.getElementById(
        'increase-quantity'
      ) as HTMLButtonElement,
    });

    it('keeps the quantity and leaves decrease enabled', () => {
      manager.updateQuantityControls(availabilityInfo({ remaining: 5 }));
      els().input.value = '3';

      manager.updateQuantityControls(
        availabilityInfo({ remaining: 5 }),
        false,
        { keepQuantity: true }
      );

      expect(els().input.value).toBe('3');
      expect(els().decrease.disabled).toBe(false);
      expect(els().increase.disabled).toBe(false);
    });

    it('lowers the quantity to what is left when stock dropped below it', () => {
      manager.updateQuantityControls(availabilityInfo({ remaining: 5 }));
      els().input.value = '4';

      manager.updateQuantityControls(
        availabilityInfo({ remaining: 2 }),
        false,
        { keepQuantity: true }
      );

      expect(els().input.value).toBe('2');
      expect(els().input.max).toBe('2');
      expect(els().increase.disabled).toBe(true);
      expect(els().decrease.disabled).toBe(false);
    });

    it('falls back to the default when the box holds nonsense', () => {
      manager.updateQuantityControls(availabilityInfo({ remaining: 5 }));
      els().input.value = '';

      manager.updateQuantityControls(
        availabilityInfo({ remaining: 5 }),
        false,
        { keepQuantity: true }
      );

      expect(els().input.value).toBe('1');
    });

    it('still resets when the variation has sold out', () => {
      manager.updateQuantityControls(availabilityInfo({ remaining: 5 }));
      els().input.value = '3';

      manager.updateQuantityControls(
        availabilityInfo({
          state: ProductAvailabilityState.OUT_OF_STOCK,
          remaining: 0,
        }),
        false,
        { keepQuantity: true }
      );

      expect(els().input.disabled).toBe(true);
      expect(els().decrease.disabled).toBe(true);
    });

    it('resets to 1 when not asked to keep it (a new variation was picked)', () => {
      manager.updateQuantityControls(availabilityInfo({ remaining: 5 }));
      els().input.value = '3';

      manager.updateQuantityControls(availabilityInfo({ remaining: 5 }));

      expect(els().input.value).toBe('1');
    });
  });

  describe('updateAddToCartButton', () => {
    it('sets enabled "Add to Cart" text for AVAILABLE', () => {
      manager.updateAddToCartButton(availabilityInfo());
      const button = document.getElementById(
        'add-to-cart-button'
      ) as HTMLButtonElement;
      expect(button.textContent).toBe('Add to Cart');
      expect(button.disabled).toBe(false);
    });

    it('sets disabled "Out of Stock" text for OUT_OF_STOCK', () => {
      manager.updateAddToCartButton(
        availabilityInfo({
          state: ProductAvailabilityState.OUT_OF_STOCK,
          remaining: 0,
          totalInventory: 0,
        })
      );
      const button = document.getElementById(
        'add-to-cart-button'
      ) as HTMLButtonElement;
      expect(button.textContent).toBe('Out of Stock');
      expect(button.disabled).toBe(true);
    });
  });

  describe('updateImageOverlay', () => {
    it('injects a stock overlay and dims the image for OUT_OF_STOCK', () => {
      manager.updateImageOverlay(
        availabilityInfo({
          state: ProductAvailabilityState.OUT_OF_STOCK,
          remaining: 0,
          totalInventory: 0,
        })
      );
      const container = document.getElementById('product-image-container');
      const overlay = container?.querySelector('[data-overlay="stock"]');
      const image = document.getElementById('product-image');
      expect(overlay).not.toBeNull();
      expect(image?.classList.contains('opacity-75')).toBe(true);
    });

    it('injects a sale overlay with the discount percent when saleInfo is given and not out of stock', () => {
      const saleInfo: SaleInfo = {
        salePrice: 10,
        originalPrice: 20,
        discountPercent: 50,
      };
      manager.updateImageOverlay(availabilityInfo(), saleInfo);
      const overlay = document
        .getElementById('product-image-container')
        ?.querySelector('[data-overlay="sale"]');
      expect(overlay?.textContent).toBe('50% Off');
    });

    it('removes an existing overlay before adding a new one', () => {
      manager.updateImageOverlay(
        availabilityInfo({
          state: ProductAvailabilityState.OUT_OF_STOCK,
          remaining: 0,
          totalInventory: 0,
        })
      );
      manager.updateImageOverlay(availabilityInfo());
      const overlays = document
        .getElementById('product-image-container')
        ?.querySelectorAll('[data-overlay]');
      expect(overlays?.length).toBe(0);
    });
  });

  describe('updateInventoryDisplay', () => {
    it('hides remaining-count for gift cards', () => {
      manager.updateInventoryDisplay(availabilityInfo(), true);
      expect(
        document.getElementById('remaining-count')?.classList.contains('hidden')
      ).toBe(true);
    });

    it('shows remaining-count text for non-gift-cards', () => {
      manager.updateInventoryDisplay(availabilityInfo({ remaining: 7 }));
      const el = document.getElementById('remaining-count');
      expect(el?.classList.contains('hidden')).toBe(false);
      expect(el?.textContent).toBe('7 available');
    });

    it('shows the sale flag only while the chosen variation is on sale', () => {
      document.body.insertAdjacentHTML(
        'beforeend',
        '<span id="sale-flag" class="hidden"></span>'
      );
      const ui = new PDPUIManager();
      const flag = document.getElementById('sale-flag')!;

      ui.updatePriceDisplay(10, {
        saleInfo: { originalPrice: 10, salePrice: 8, discountPercent: 20 },
      });
      expect(flag.classList.contains('hidden')).toBe(false);

      ui.updatePriceDisplay(10);
      expect(flag.classList.contains('hidden')).toBe(true);
    });

    it('says "Last one" rather than "1 available"', () => {
      manager.updateInventoryDisplay(availabilityInfo({ remaining: 1 }));
      expect(document.getElementById('remaining-count')?.textContent).toBe(
        'Last one'
      );
    });

    it('counts stock only when some variation has two or more', () => {
      expect(countWorthShowing([{ quantity: 1 }, { quantity: 1 }])).toBe(false);
      expect(countWorthShowing([{ quantity: 0 }, {}])).toBe(false);
      expect(countWorthShowing([{ quantity: 1 }, { quantity: 2 }])).toBe(true);
    });

    describe('when no variation has two or more', () => {
      const draw = (
        info: Partial<ProductAvailabilityInfo>,
        saleInfo?: SaleInfo
      ) => {
        document.body.insertAdjacentHTML(
          'beforeend',
          '<div id="quantity-section"></div>'
        );
        manager.updateAvailabilityDisplay(
          availabilityInfo({ remaining: 1, ...info }),
          saleInfo,
          false,
          { showCount: false }
        );
        const hidden = (id: string) =>
          document.getElementById(id)!.classList.contains('hidden');
        return {
          row: hidden('quantity-section'),
          count: hidden('remaining-count'),
        };
      };

      it('has no stock row', () => {
        expect(draw({})).toEqual({ row: true, count: true });
      });

      it('keeps the row for a sale, without the count', () => {
        const sale = { originalPrice: 10, salePrice: 8, discountPercent: 20 };
        expect(draw({}, sale)).toEqual({ row: false, count: true });
      });

      it('still says when the only one is in the cart', () => {
        expect(
          draw({
            state: ProductAvailabilityState.ALL_IN_CART,
            remaining: 0,
            inCart: 1,
          })
        ).toEqual({ row: false, count: false });
      });
    });

    it('shows the in-cart count only when inCart > 0', () => {
      manager.updateInventoryDisplay(availabilityInfo({ inCart: 2 }));
      const el = document.getElementById('cart-quantity');
      expect(el?.classList.contains('hidden')).toBe(false);
      expect(el?.textContent).toBe('(2 in cart)');
    });

    it('says "All in your cart" instead of a count of none', () => {
      manager.updateInventoryDisplay(
        availabilityInfo({
          state: ProductAvailabilityState.ALL_IN_CART,
          remaining: 0,
          inCart: 2,
          totalInventory: 2,
        })
      );
      expect(document.getElementById('remaining-count')?.textContent).toBe(
        'All in your cart'
      );
      expect(
        document.getElementById('cart-quantity')?.classList.contains('hidden')
      ).toBe(true);
    });

    it('hides the in-cart count when inCart is 0', () => {
      manager.updateInventoryDisplay(availabilityInfo({ inCart: 0 }));
      expect(
        document.getElementById('cart-quantity')?.classList.contains('hidden')
      ).toBe(true);
    });
  });

  describe('updatePriceDisplay', () => {
    it('sets the formatted price and hides original-price-display when no saleInfo', () => {
      manager.updatePriceDisplay(19.99);
      expect(document.getElementById('price-display')?.textContent).toContain(
        '19.99'
      );
      expect(
        document
          .getElementById('original-price-display')
          ?.classList.contains('hidden')
      ).toBe(true);
    });

    it('shows strikethrough original price and sale price when saleInfo is given', () => {
      const saleInfo: SaleInfo = {
        salePrice: 15,
        originalPrice: 20,
        discountPercent: 25,
      };
      manager.updatePriceDisplay(15, { saleInfo });
      const original = document.getElementById('original-price-display');
      expect(original?.classList.contains('hidden')).toBe(false);
      expect(original?.textContent).toContain('20.00');
      expect(document.getElementById('price-display')?.textContent).toContain(
        '15.00'
      );
    });

    it('re-attaches unit-display as a child of price-display and shows it when a unit is passed', () => {
      manager.updatePriceDisplay(10, { unit: 'per lb' });
      const priceDisplay = document.getElementById('price-display');
      const unitDisplay = document.getElementById('unit-display');
      expect(priceDisplay?.contains(unitDisplay as Node)).toBe(true);
      expect(unitDisplay?.classList.contains('hidden')).toBe(false);
      expect(unitDisplay?.textContent).toBe('per lb');
    });

    it('re-attaches unit-display but keeps it hidden when no unit is passed', () => {
      manager.updatePriceDisplay(10);
      const priceDisplay = document.getElementById('price-display');
      const unitDisplay = document.getElementById('unit-display');
      expect(priceDisplay?.contains(unitDisplay as Node)).toBe(true);
      expect(unitDisplay?.classList.contains('hidden')).toBe(true);
    });

    it('prefixes sale and regular prices with sr-only labels when saleInfo is given', () => {
      const saleInfo: SaleInfo = {
        salePrice: 15,
        originalPrice: 20,
        discountPercent: 25,
      };
      manager.updatePriceDisplay(15, { saleInfo });
      const original = document.getElementById('original-price-display');
      const priceDisplay = document.getElementById('price-display');
      expect(original?.querySelector('.sr-only')?.textContent).toBe(
        'Regular price '
      );
      expect(original?.textContent).toContain('20.00');
      expect(priceDisplay?.querySelector('.sr-only')?.textContent).toBe(
        'Sale price '
      );
      expect(priceDisplay?.textContent).toContain('15.00');
      expect(original?.hasAttribute('aria-label')).toBe(false);
      expect(priceDisplay?.hasAttribute('aria-label')).toBe(false);
    });

    it('drops the sr-only labels on a sale-to-non-sale variant switch', () => {
      const saleInfo: SaleInfo = {
        salePrice: 15,
        originalPrice: 20,
        discountPercent: 25,
      };
      manager.updatePriceDisplay(15, { saleInfo });
      manager.updatePriceDisplay(19.99);
      const original = document.getElementById('original-price-display');
      const priceDisplay = document.getElementById('price-display');
      expect(original?.querySelector('.sr-only')).toBeNull();
      expect(priceDisplay?.querySelector('.sr-only')).toBeNull();
      expect(priceDisplay?.textContent).toContain('19.99');
    });
  });

  describe('updateAttributeButtonStates', () => {
    // The PDP's chips live under .product-info (the manager's default root)
    function setupButton(): void {
      document.body.innerHTML += `
        <div class="product-info">
          <button data-attribute-type="color" data-attribute-value="red"></button>
          <button data-attribute-type="color" data-attribute-value="blue"></button>
        </div>
      `;
    }

    function getButton(value: string): HTMLButtonElement {
      return document.querySelector(
        `[data-attribute-value="${value}"]`
      ) as HTMLButtonElement;
    }

    it('marks an available, unselected button with input surface styling', () => {
      setupButton();
      manager.updateAttributeButtonStates(
        { color: ['red', 'blue'] },
        { color: 'red' },
        () => true
      );
      const blue = getButton('blue');
      expect(blue.className).toBe(
        'min-w-min min-h-13 grow basis-11 whitespace-nowrap px-2 py-2 rounded-sm attribute-button cursor-pointer relative inline-flex items-center justify-center bg-(--surface-tertiary) text-(--content-body) hover:brightness-110'
      );
      expect(blue.getAttribute('aria-pressed')).toBe('false');
      expect(blue.hasAttribute('aria-label')).toBe(false);
    });

    it('marks an available, selected button with selected-surface styling and no out-of-stock styling', () => {
      setupButton();
      manager.updateAttributeButtonStates(
        { color: ['red', 'blue'] },
        { color: 'red' },
        () => true
      );
      const red = getButton('red');
      expect(red.className).toBe(
        'min-w-min min-h-13 grow basis-11 whitespace-nowrap px-2 py-2 rounded-sm attribute-button cursor-pointer relative inline-flex items-center justify-center bg-(--ui-variant-selected-surface) text-(--ui-variant-selected-text) font-semibold'
      );
      expect(red.getAttribute('aria-pressed')).toBe('true');
      expect(red.classList.contains('line-through')).toBe(false);
      expect(red.hasAttribute('aria-label')).toBe(false);
    });

    it('marks an unavailable, unselected button with out-of-stock styling and aria-label', () => {
      setupButton();
      manager.updateAttributeButtonStates(
        { color: ['red', 'blue'] },
        { color: 'red' },
        (_type, value) => value !== 'blue'
      );
      const blue = getButton('blue');
      expect(blue.className).toBe(
        'min-w-min min-h-13 grow basis-11 whitespace-nowrap px-2 py-2 rounded-sm attribute-button cursor-pointer relative inline-flex items-center justify-center pdp-cell-out text-(--content-meta)! line-through'
      );
      expect(blue.getAttribute('aria-pressed')).toBe('false');
      expect(blue.getAttribute('aria-label')).toBe('blue — out of stock');
    });

    it('hatches, without striking, a choice that only comes with another pick', () => {
      setupButton();
      manager.updateAttributeButtonStates(
        { color: ['red', 'blue'] },
        { color: 'red', size: 'Small' },
        () => true,
        (_type, value) => value === 'blue'
      );
      const blue = getButton('blue');
      expect(blue.className).toContain('pdp-cell-out');
      expect(blue.className).toContain('text-(--content-body)');
      expect(blue.className).not.toContain('line-through');
      expect(blue.className).not.toContain('bg-(--surface-tertiary)');
      expect(blue.getAttribute('aria-label')).toBe(
        'blue — not offered in Small'
      );
    });

    it('still shows a choice as sold out when switching to it buys nothing', () => {
      setupButton();
      manager.updateAttributeButtonStates(
        { color: ['red', 'blue'] },
        { color: 'red', size: 'Small' },
        (_type, value) => value !== 'blue',
        (_type, value) => value === 'blue'
      );
      const blue = getButton('blue');
      expect(blue.className).toContain('line-through');
      expect(blue.getAttribute('aria-label')).toBe('blue — out of stock');
    });

    it('marks an unavailable, selected button with out-of-stock styling and a ring instead of the selected fill', () => {
      setupButton();
      manager.updateAttributeButtonStates(
        { color: ['red', 'blue'] },
        { color: 'red' },
        () => false
      );
      const red = getButton('red');
      expect(red.className).toBe(
        'min-w-min min-h-13 grow basis-11 whitespace-nowrap px-2 py-2 rounded-sm attribute-button cursor-pointer relative inline-flex items-center justify-center pdp-cell-out text-(--content-meta)! line-through ring-2 ring-inset ring-(--ui-variant-selected-border)'
      );
      expect(red.getAttribute('aria-pressed')).toBe('true');
      expect(red.getAttribute('aria-label')).toBe('red — out of stock');
    });

    it('fully replaces classes on a transition between states rather than accumulating them', () => {
      setupButton();
      const red = getButton('red');

      manager.updateAttributeButtonStates(
        { color: ['red', 'blue'] },
        { color: 'red' },
        () => true
      );
      expect(red.classList.contains('line-through')).toBe(false);
      expect(red.classList.contains('bg-(--ui-variant-selected-surface)')).toBe(
        true
      );

      manager.updateAttributeButtonStates(
        { color: ['red', 'blue'] },
        { color: 'red' },
        () => false
      );
      expect(red.classList.contains('bg-(--ui-variant-selected-surface)')).toBe(
        false
      );
      expect(red.classList.contains('line-through')).toBe(true);
      expect(red.classList.contains('ring-2')).toBe(true);
      expect(red.getAttribute('aria-label')).toBe('red — out of stock');
    });
  });

  describe('updateAttributeButtonStates: only its own chips', () => {
    // QuickView is mounted on every page, so on a product page a second set of
    // [data-attribute-type] chips sits elsewhere in the document.
    const chips = `
      <div class="product-info">
        <button id="pdp-red" data-attribute-type="color" data-attribute-value="red"></button>
      </div>
      <div id="quick-view-attributes">
        <button id="qv-red" data-attribute-type="color" data-attribute-value="red" class="untouched"></button>
      </div>`;

    it("leaves chips outside its root alone (the PDP manager ignores QuickView's)", () => {
      document.body.insertAdjacentHTML('beforeend', chips);

      manager.updateAttributeButtonStates(
        { color: ['red'] },
        { color: 'red' },
        () => true
      );

      expect(
        document.getElementById('pdp-red')!.getAttribute('aria-pressed')
      ).toBe('true');
      const qv = document.getElementById('qv-red')!;
      expect(qv.hasAttribute('aria-pressed')).toBe(false);
      expect(qv.className).toBe('untouched');
    });

    it("honors a custom root (QuickView's manager ignores the PDP's)", () => {
      document.body.insertAdjacentHTML('beforeend', chips);
      const quickView = new PDPUIManager({
        attributeRoot: '#quick-view-attributes',
      });

      quickView.updateAttributeButtonStates(
        { color: ['red'] },
        { color: 'red' },
        () => true
      );

      expect(
        document.getElementById('qv-red')!.getAttribute('aria-pressed')
      ).toBe('true');
      expect(
        document.getElementById('pdp-red')!.hasAttribute('aria-pressed')
      ).toBe(false);
    });

    it('does nothing, and does not throw, when its root is not on the page', () => {
      document.body.insertAdjacentHTML(
        'beforeend',
        '<button data-attribute-type="color" data-attribute-value="red"></button>'
      );

      expect(() =>
        manager.updateAttributeButtonStates(
          { color: ['red'] },
          { color: 'red' },
          () => true
        )
      ).not.toThrow();
      expect(
        document
          .querySelector('[data-attribute-value="red"]')!
          .hasAttribute('aria-pressed')
      ).toBe(false);
    });
  });

  describe('getQuantityValue / resetQuantityToOne', () => {
    it('round-trips: reset sets value to 1, and getQuantityValue reads it back', () => {
      const input = document.getElementById(
        'quantity-input'
      ) as HTMLInputElement;
      input.value = '5';
      expect(manager.getQuantityValue()).toBe(5);

      manager.resetQuantityToOne();
      expect(input.value).toBe('1');
      expect(manager.getQuantityValue()).toBe(1);
    });
  });

  describe('hero image swap with a <picture> (AVIF/WebP sources)', () => {
    const OLD = 'https://items-images-sandbox.s3.amazonaws.com/OLD.jpg';
    const NEW = 'https://items-images-sandbox.s3.amazonaws.com/NEW.jpg';

    function setupPicture(): HTMLImageElement {
      // Swap the plain <img> from setupDom() for the SSR <picture> structure
      document.getElementById('product-image')!.outerHTML = `<picture>
        <source type="image/avif" srcset="/.netlify/images?url=OLD&fm=avif 320w">
        <source type="image/webp" srcset="/.netlify/images?url=OLD&fm=webp 320w">
        <img id="product-image" src="/.netlify/images?url=OLD"
             srcset="/.netlify/images?url=OLD 320w" sizes="100vw">
      </picture>`;
      manager.refreshElements();
      return document.getElementById('product-image') as HTMLImageElement;
    }

    it('setHeroImage removes the stale <source> elements and repoints src/srcset', () => {
      const img = setupPicture();
      setHeroImage(img, NEW);

      expect(document.querySelectorAll('picture source').length).toBe(0);
      expect(img.src).toBe(NEW);
      const srcset = decodeURIComponent(img.getAttribute('srcset') ?? '');
      expect(srcset).toContain(NEW);
      expect(srcset).not.toContain('OLD');
      expect(img.getAttribute('sizes')).toBe('100vw');
    });

    it('updateProductImage (variant change) swaps through a <picture>', () => {
      const img = setupPicture();
      manager.updateProductImage(NEW);

      expect(document.querySelectorAll('picture source').length).toBe(0);
      expect(decodeURIComponent(img.getAttribute('srcset') ?? '')).toContain(
        NEW
      );
    });

    it('updatePhotoStack (variant with its own image set) swaps through a <picture>', () => {
      const img = setupPicture();
      manager.updatePhotoStack([NEW, OLD]);

      expect(document.querySelectorAll('picture source').length).toBe(0);
      expect(img.src).toBe(NEW);
      expect(decodeURIComponent(img.getAttribute('srcset') ?? '')).toContain(
        NEW
      );
    });

    // Fewer photos make the row shorter, which pushes the sticky panel up
    it('updatePhotoStack scrolls back by however far the info panel moved', () => {
      const info = document.createElement('div');
      info.className = 'product-info';
      document.body.append(info);
      const tops = [64, -200];
      info.getBoundingClientRect = () => ({ top: tops.shift() }) as DOMRect;
      const scrollBy = vi
        .spyOn(window, 'scrollBy')
        .mockImplementation(() => {});

      manager.updatePhotoStack([NEW]);

      expect(scrollBy).toHaveBeenCalledWith({
        top: -264,
        behavior: 'instant',
      });
      scrollBy.mockRestore();
      info.remove();
    });

    it('updatePhotoStack leaves the scroll alone when the panel stays put', () => {
      const info = document.createElement('div');
      info.className = 'product-info';
      document.body.append(info);
      const scrollBy = vi
        .spyOn(window, 'scrollBy')
        .mockImplementation(() => {});

      manager.updatePhotoStack([NEW]);

      expect(scrollBy).not.toHaveBeenCalled();
      scrollBy.mockRestore();
      info.remove();
    });

    it('is a no-op when the hero already shows that image (keeps sources and the preloaded URL)', () => {
      const img = setupPicture();
      const proxied = `/.netlify/images?${new URLSearchParams({ url: OLD, w: '800' })}`;
      img.setAttribute('src', proxied);
      const srcsetBefore = img.getAttribute('srcset');

      setHeroImage(img, OLD);

      expect(document.querySelectorAll('picture source').length).toBe(2);
      expect(img.getAttribute('src')).toBe(proxied);
      expect(img.getAttribute('srcset')).toBe(srcsetBefore);
    });

    it('records the original URL on the element, including when the swap is a no-op', () => {
      const img = setupPicture();
      setHeroImage(img, NEW);
      expect(img.dataset.heroSrc).toBe(NEW);

      // A load error replaces src with a placeholder; the original survives
      img.src = 'data:image/svg+xml,logo';
      expect(img.dataset.heroSrc).toBe(NEW);

      // Re-applying the same image is a no-op for the markup but still records it
      const proxied = `/.netlify/images?${new URLSearchParams({ url: OLD, w: '800' })}`;
      img.setAttribute('src', proxied);
      delete img.dataset.heroSrc;
      setHeroImage(img, OLD);
      expect(img.dataset.heroSrc).toBe(OLD);
    });

    it('clears srcset for a non-remote URL so a stale srcset cannot override src', () => {
      const img = setupPicture();
      setHeroImage(img, 'data:image/png;base64,AAAA');

      expect(img.hasAttribute('srcset')).toBe(false);
      expect(img.src).toContain('data:image/png');
    });

    it('is a no-op for an empty URL', () => {
      const img = setupPicture();
      setHeroImage(img, '');

      expect(document.querySelectorAll('picture source').length).toBe(2);
      expect(img.getAttribute('srcset')).toContain('OLD');
    });

    it('works on a plain <img> with no <picture>', () => {
      const img = document.getElementById('product-image') as HTMLImageElement;
      setHeroImage(img, NEW);

      expect(img.src).toBe(NEW);
      // No srcset and no picture: nothing to optimize, none added
      expect(img.hasAttribute('srcset')).toBe(false);
    });
  });

  describe('updatePhotoStack', () => {
    const extras = () =>
      Array.from(document.querySelectorAll<HTMLElement>('[data-photo]')).map(
        (el) => el.dataset.src
      );

    it('puts the first image in the hero and stacks the rest after it', () => {
      manager.updatePhotoStack(['a.jpg', 'b.jpg', 'c.jpg']);

      expect(
        (document.getElementById('product-image') as HTMLImageElement).src
      ).toContain('a.jpg');
      expect(extras()).toEqual(['b.jpg', 'c.jpg']);
    });

    it('drops the previous photos for a variant with one image or none', () => {
      manager.updatePhotoStack(['a.jpg', 'b.jpg']);
      manager.updatePhotoStack(['z.jpg']);
      expect(extras()).toEqual([]);

      manager.updatePhotoStack(['a.jpg', 'b.jpg']);
      manager.updatePhotoStack(undefined);
      expect(extras()).toEqual([]);
    });
  });

  describe('announce', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    const liveText = () =>
      document.getElementById('pdp-live-status')?.textContent;

    it('writes the message into #pdp-live-status after the debounce', () => {
      manager.announce('Large, $10.00, in stock, 5 available');
      expect(liveText()).toBe('');
      vi.advanceTimersByTime(250);
      expect(liveText()).toBe('Large, $10.00, in stock, 5 available');
    });

    it('announces only the last of two rapid calls', () => {
      manager.announce('first');
      vi.advanceTimersByTime(100);
      manager.announce('second');
      vi.advanceTimersByTime(250);
      expect(liveText()).toBe('second');
    });

    it('does not throw when the live region is missing', () => {
      document.getElementById('pdp-live-status')?.remove();
      const noRegion = new PDPUIManager();
      expect(() => {
        noRegion.announce('anything');
        vi.advanceTimersByTime(250);
      }).not.toThrow();
    });
  });

  describe('announceVariantChange', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    const liveText = () =>
      document.getElementById('pdp-live-status')?.textContent;

    it('composes "<label>, <price>, in stock, N available"', () => {
      manager.announceVariantChange({
        label: 'Large Blue',
        price: 12.5,
        info: availabilityInfo({ remaining: 3 }),
      });
      vi.advanceTimersByTime(250);
      expect(liveText()).toBe('Large Blue, $12.50, in stock, 3 available');
    });

    it('announces out of stock', () => {
      manager.announceVariantChange({
        label: 'Small',
        price: 10,
        info: availabilityInfo({
          state: ProductAvailabilityState.OUT_OF_STOCK,
          totalInventory: 0,
          remaining: 0,
        }),
      });
      vi.advanceTimersByTime(250);
      expect(liveText()).toBe('Small, $10.00, out of stock');
    });

    it('announces all in cart', () => {
      manager.announceVariantChange({
        label: 'Small',
        price: 10,
        info: availabilityInfo({
          state: ProductAvailabilityState.ALL_IN_CART,
          totalInventory: 2,
          inCart: 2,
          remaining: 0,
        }),
      });
      vi.advanceTimersByTime(250);
      expect(liveText()).toBe('Small, $10.00, all in cart');
    });
  });

  // Plan 224: the product page, the manager and QuickView share one chip style.
  describe('shared chip classes', () => {
    it('every chip is at least 44px', () => {
      for (const [a, sel] of [
        [true, false],
        [true, true],
        [false, false],
        [false, true],
      ] as const) {
        const c = attributeChipClass(a, sel);
        expect(c).toMatch(/\b(min-w-11|basis-11)\b/);
        expect(c).toContain('min-h-13');
      }
    });

    it("QuickView's cells are 36px, and 44px for fingers", () => {
      for (const c of [
        attributeChipClass(true, false, false),
        ATTRIBUTE_VALUE_SPAN_CLASS,
      ]) {
        expect(c).toContain('min-h-9');
        expect(c).toContain('pointer-coarse:min-h-11');
      }
    });

    it('a sold-out chip never carries the selected fill; selected and sold out gets a ring', () => {
      for (const marker of [true, false]) {
        const soldOutSelected = attributeChipClass(false, true, marker);
        expect(soldOutSelected).not.toContain(
          'bg-(--ui-variant-selected-surface)'
        );
        expect(soldOutSelected).not.toContain('bg-(--surface-tertiary)');
        expect(soldOutSelected).toContain('ring-2');
        expect(soldOutSelected).toContain('line-through');
        expect(attributeChipClass(false, false, marker)).not.toContain(
          'ring-2'
        );
      }
    });

    it("both are cells that share a row; only the product page's carry the marker", () => {
      expect(attributeChipClass(true, false)).toContain('grow');
      expect(attributeChipClass(true, false)).toContain(
        'bg-(--surface-tertiary)'
      );
      expect(attributeChipClass(true, true)).toContain(
        'bg-(--ui-variant-selected-surface)'
      );
      expect(attributeChipClass(false, false)).toContain('pdp-cell-out');

      expect(attributeChipClass(true, false, false)).toContain('grow');
      expect(attributeChipClass(true, false, false)).toContain(
        'bg-(--surface-tertiary)'
      );
      expect(attributeChipClass(true, false, false)).not.toContain(
        'attribute-button'
      );
    });

    it('the fallback variation buttons look like the chips, without the marker', () => {
      document.body.innerHTML += `
        <button data-variation-id="a" data-in-stock="true"></button>
        <button data-variation-id="b" data-in-stock="false"></button>`;
      const buttons = document.querySelectorAll('[data-variation-id]');

      manager.updateVariationButtonStates(buttons, 'b');

      expect(buttons[0].className).toBe(variationChipClass(true, false));
      expect(buttons[1].className).toBe(variationChipClass(false, true));
      expect(variationChipClass(true, false)).not.toContain('attribute-button');
      expect(variationChipClass(false, true)).toContain('line-through');
    });

    it('only the PDP carries the attribute-button marker', () => {
      expect(attributeChipClass(true, false)).toContain('attribute-button');
      expect(attributeChipClass(true, false, false)).not.toContain(
        'attribute-button'
      );
      expect(attributeChipClass(true, false, false)).toContain('min-h-11');
    });

    it('a manager built with attributeChipMarker: false leaves the marker off', () => {
      const own = new PDPUIManager({
        attributeRoot: '#own',
        attributeChipMarker: false,
      } as never);
      document.body.innerHTML += `<div id="own"><button data-attribute-type="c" data-attribute-value="x"></button></div>`;
      own.updateAttributeButtonStates({ c: ['x'] }, { c: 'x' }, () => true);
      expect(
        (document.querySelector('#own button') as HTMLElement).className
      ).toBe(attributeChipClass(true, true, false));
    });

    it('the manager applies the same strings', () => {
      document.body.innerHTML += `<div class="product-info"><button data-attribute-type="c" data-attribute-value="x"></button></div>`;
      manager.updateAttributeButtonStates(
        { c: ['x'] },
        { c: 'x' },
        () => false
      );
      expect(
        (document.querySelector('[data-attribute-value="x"]') as HTMLElement)
          .className
      ).toBe(attributeChipClass(false, true));
    });
  });
});

describe('PDPUIManager stepper', () => {
  it('hides the stepper it was given, and leaves a page’s own alone', () => {
    document.body.innerHTML = `
      <div id="quantity-stepper"></div>
      <div id="qv-stepper"><input id="qv-qty" value="1" /></div>`;
    const manager = new PDPUIManager({
      quantityInput: 'qv-qty',
      stepper: 'qv-stepper',
      quantitySection: null,
    });

    manager.updateQuantityControls(
      availabilityInfo({ totalInventory: 1, remaining: 1 })
    );

    expect(
      document.getElementById('qv-stepper')!.classList.contains('hidden')
    ).toBe(true);
    expect(
      document.getElementById('quantity-stepper')!.classList.contains('hidden')
    ).toBe(false);
  });

  it('puts no badge on a photo when told there is no container', () => {
    document.body.innerHTML = `<div id="product-image-container"></div>`;
    const manager = new PDPUIManager({ imageContainer: null });

    manager.updateImageOverlay(
      availabilityInfo({ state: ProductAvailabilityState.OUT_OF_STOCK })
    );

    expect(document.querySelector('[data-overlay]')).toBeNull();
  });
});
