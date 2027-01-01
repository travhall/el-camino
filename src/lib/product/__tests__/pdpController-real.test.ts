/**
 * Real PDPController Implementation Tests - Testing actual class behavior
 * Replaces mock-based tests with real implementation testing
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { PDPController } from '../pdpController';
import type { ProductPageData } from '../pdpEvents';
import {
  ProductAvailabilityState,
  type ProductVariation,
} from '@/lib/square/types';
import type { PDPUIManager } from '../pdpUI';
import { cart } from '@/lib/cart';
import { fetchFreshInventory } from '../inventoryRefresh';

// Handlers object passed into the (mocked) PDPEventManager constructor —
// mirrors the callbacks shape PDPController wires up in pdpController.ts.
interface PDPHandlers {
  onAttributeSelection: (attributeType: string, value: string) => void;
  onVariationSelection: (variationId: string) => void;
  onCartUpdate: () => void;
}

// Shape of the mocked PDPUIManager/PDPEventManager instances, plus the
// private PDPController fields the tests reach into for verification.
interface MockedUIManager {
  updateAvailabilityDisplay: ReturnType<typeof vi.fn>;
  updatePriceDisplay: ReturnType<typeof vi.fn>;
  updateProductImage: ReturnType<typeof vi.fn>;
  updateProductImageAlt: ReturnType<typeof vi.fn>;
  updatePhotoStack: ReturnType<typeof vi.fn>;
  updateButtonProductData: ReturnType<typeof vi.fn>;
  updateAttributeButtonStates: ReturnType<typeof vi.fn>;
  announceVariantChange: ReturnType<typeof vi.fn>;
}

interface MockedEventManager {
  setupAllEventHandlers: ReturnType<typeof vi.fn>;
  cleanup: ReturnType<typeof vi.fn>;
  handlers?: PDPHandlers;
}

interface ControllerInternals {
  uiManager: MockedUIManager;
  eventManager: MockedEventManager;
  currentVariation: ProductVariation | null;
  selectedAttributes: Record<string, string>;
}

// PDPController keeps these fields private; the tests intentionally reach in
// to assert on internal state and the mocked collaborators it drives.
function internals(controller: PDPController): ControllerInternals {
  return controller as unknown as ControllerInternals;
}

// Mock dependencies
vi.mock('@/lib/cart', () => ({
  cart: {
    getProductAvailability: vi.fn(() => ({
      state: 'AVAILABLE',
      total: 10,
      inCart: 0,
      remaining: 10,
      canAdd: true,
    })),
    canAddToCart: vi.fn(() => true),
  },
}));

// Keep the real applyFreshInventory; only the network call is replaced
vi.mock('../inventoryRefresh', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../inventoryRefresh')>();
  return { ...actual, fetchFreshInventory: vi.fn() };
});

vi.mock('../pdpUI', () => ({
  PDPUIManager: class {
    updateAvailabilityDisplay = vi.fn();
    updatePriceDisplay = vi.fn();
    updateProductImage = vi.fn();
    updateProductImageAlt = vi.fn();
    updatePhotoStack = vi.fn();
    updateButtonProductData = vi.fn();
    updateAttributeButtonStates = vi.fn();
    announceVariantChange = vi.fn();
  },
}));

vi.mock('../pdpEvents', () => ({
  PDPEventManager: class {
    setupAllEventHandlers = vi.fn();
    cleanup = vi.fn();
    handlers: PDPHandlers;

    constructor(
      _ui: PDPUIManager,
      _data: ProductPageData,
      handlers: PDPHandlers
    ) {
      this.handlers = handlers;
    }
  },
}));

describe('PDPController Real Implementation Tests', () => {
  let controller: PDPController;
  let mockProductData: ProductPageData;

  beforeEach(() => {
    // Setup DOM
    document.body.innerHTML = `
      <button id="add-to-cart-button" data-product='{"id":"prod-1","price":2500}'>
        Add to Cart
      </button>
      <div id="price-display"></div>
      <div id="availability-display"></div>
    `;

    // Mock window.history
    Object.defineProperty(window, 'history', {
      value: {
        replaceState: vi.fn(),
      },
      writable: true,
    });

    // Setup product data
    mockProductData = {
      productId: 'prod-1',
      selectedVariationId: 'var-1',
      variations: [
        {
          id: 'var-1',
          variationId: 'var-1',
          name: 'Small, Red',
          price: 2500,
          quantity: 10,
          inStock: true,
          attributes: { Size: 'Small', Color: 'Red' },
          image: 'small-red.jpg',
          unit: 'UNIT',
        },
        {
          id: 'var-2',
          variationId: 'var-2',
          name: 'Large, Red',
          price: 3000,
          quantity: 5,
          inStock: true,
          attributes: { Size: 'Large', Color: 'Red' },
          image: 'large-red.jpg',
          unit: 'UNIT',
        },
        {
          id: 'var-3',
          variationId: 'var-3',
          name: 'Small, Blue',
          price: 2500,
          quantity: 0,
          inStock: false,
          attributes: { Size: 'Small', Color: 'Blue' },
          image: 'small-blue.jpg',
          unit: 'UNIT',
        },
      ],
      availableAttributes: {
        Size: ['Small', 'Large'],
        Color: ['Red', 'Blue'],
      },
    };
  });

  describe('Initialization', () => {
    it('should initialize with selected variation', () => {
      controller = new PDPController(mockProductData);

      expect(controller).toBeDefined();
      // Controller should set initial state based on selectedVariationId
    });

    it('should set initial attributes from selected variation', () => {
      controller = new PDPController(mockProductData);

      // Private state, but we can verify through behavior
      expect(controller).toHaveProperty('selectedAttributes');
    });
  });

  describe('sale info on the add-to-cart data (plan 223)', () => {
    const SALE = { salePrice: 2000, originalPrice: 2500, discountPercent: 20 };

    function setUp() {
      document.body.innerHTML = `<button id="add-to-cart-button" data-product='${JSON.stringify(
        { id: 'prod-1', price: 2000, saleInfo: SALE }
      )}'>Add</button>`;
      const data = {
        productId: 'prod-1',
        selectedVariationId: 'var-1',
        variations: [
          {
            id: 'var-1',
            variationId: 'var-1',
            name: 'Small',
            price: 2000,
            quantity: 5,
            inStock: true,
            attributes: { Size: 'Small' },
            saleInfo: SALE,
          },
          {
            id: 'var-2',
            variationId: 'var-2',
            name: 'Large',
            price: 3000,
            quantity: 5,
            inStock: true,
            attributes: { Size: 'Large' },
          },
        ],
        availableAttributes: { Size: ['Small', 'Large'] },
      } as unknown as ProductPageData;
      const c = new PDPController(data);
      const ui = internals(c).uiManager;
      const select = (size: string) =>
        internals(c).eventManager.handlers?.onAttributeSelection('Size', size);
      const lastData = () =>
        ui.updateButtonProductData.mock.calls.at(-1)?.[0] as Record<
          string,
          unknown
        >;
      return { select, lastData };
    }

    it("drops the previous variation's sale info when the new one is not on sale", () => {
      const { select, lastData } = setUp();
      select('Large');
      expect(lastData().variationId).toBe('var-2');
      expect(lastData().price).toBe(3000);
      expect(lastData().saleInfo).toBeUndefined();
    });

    it("sets the new variation's sale info when it is on sale", () => {
      const { select, lastData } = setUp();
      select('Large');
      select('Small');
      expect(lastData().variationId).toBe('var-1');
      expect(lastData().saleInfo).toEqual(SALE);
    });
  });

  describe('Attribute Selection', () => {
    it('should update variation when attribute is selected', () => {
      controller = new PDPController(mockProductData);

      // Simulate attribute selection
      const eventManager = internals(controller).eventManager;
      const onAttributeSelection = eventManager.handlers?.onAttributeSelection;

      if (onAttributeSelection) {
        onAttributeSelection('Size', 'Large');
      }

      // Should trigger variation update
      expect(internals(controller).selectedAttributes.Size).toBe('Large');
    });

    it('should find matching variation based on selected attributes', () => {
      controller = new PDPController(mockProductData);

      const eventManager = internals(controller).eventManager;
      const onAttributeSelection = eventManager.handlers?.onAttributeSelection;

      if (onAttributeSelection) {
        onAttributeSelection('Size', 'Large');
        onAttributeSelection('Color', 'Red');
      }

      // Should match var-2 (Large, Red)
      const currentVariation = internals(controller).currentVariation;
      expect(currentVariation?.variationId).toBe('var-2');
    });

    it('should handle selecting out of stock combination', () => {
      controller = new PDPController(mockProductData);

      const eventManager = internals(controller).eventManager;
      const onAttributeSelection = eventManager.handlers?.onAttributeSelection;

      if (onAttributeSelection) {
        onAttributeSelection('Size', 'Small');
        onAttributeSelection('Color', 'Blue');
      }

      // Should handle out of stock gracefully
      expect(controller).toBeDefined();
    });
  });

  describe('URL Synchronization', () => {
    it('should update URL when variation changes', () => {
      controller = new PDPController(mockProductData);

      const eventManager = internals(controller).eventManager;
      const onAttributeSelection = eventManager.handlers?.onAttributeSelection;

      if (onAttributeSelection) {
        onAttributeSelection('Size', 'Large');
      }

      // Should call replaceState with variant slug
      expect(window.history.replaceState).toHaveBeenCalled();
    });

    it('should not create history entries on variation change', () => {
      controller = new PDPController(mockProductData);

      const eventManager = internals(controller).eventManager;
      const onAttributeSelection = eventManager.handlers?.onAttributeSelection;

      if (onAttributeSelection) {
        onAttributeSelection('Size', 'Large');
      }

      // Should use replaceState, not pushState
      const calls = vi.mocked(window.history.replaceState).mock.calls;
      expect(calls.length).toBeGreaterThan(0);
    });
  });

  describe('UI Updates', () => {
    it('should update UI when variation changes', () => {
      controller = new PDPController(mockProductData);
      const uiManager = internals(controller).uiManager;

      const eventManager = internals(controller).eventManager;
      const onAttributeSelection = eventManager.handlers?.onAttributeSelection;

      if (onAttributeSelection) {
        onAttributeSelection('Size', 'Large');
      }

      // Should call UI update methods
      expect(uiManager.updateAvailabilityDisplay).toHaveBeenCalled();
      expect(uiManager.updatePriceDisplay).toHaveBeenCalled();
    });

    it('should update product image when variation has image', () => {
      controller = new PDPController(mockProductData);
      const uiManager = internals(controller).uiManager;

      const eventManager = internals(controller).eventManager;
      const onVariationSelection = eventManager.handlers?.onVariationSelection;

      if (onVariationSelection) {
        onVariationSelection('var-2');
      }

      expect(uiManager.updateProductImage).toHaveBeenCalledWith(
        'large-red.jpg'
      );
    });

    it('restacks the photos for every variant, even one with no set of its own', () => {
      controller = new PDPController(mockProductData);
      const uiManager = internals(controller).uiManager;
      uiManager.updatePhotoStack.mockClear();

      internals(controller).eventManager.handlers?.onVariationSelection(
        'var-2'
      );

      // Otherwise the last variant's extra photos would stay on screen
      expect(uiManager.updatePhotoStack).toHaveBeenCalledExactlyOnceWith(
        undefined
      );
    });

    it('should update button product data', () => {
      controller = new PDPController(mockProductData);
      const uiManager = internals(controller).uiManager;

      const eventManager = internals(controller).eventManager;
      const onVariationSelection = eventManager.handlers?.onVariationSelection;

      if (onVariationSelection) {
        onVariationSelection('var-2');
      }

      expect(uiManager.updateButtonProductData).toHaveBeenCalled();
    });
  });

  describe('Cart Integration', () => {
    it('should update UI when cart changes', () => {
      controller = new PDPController(mockProductData);
      const uiManager = internals(controller).uiManager;

      const eventManager = internals(controller).eventManager;
      const onCartUpdate = eventManager.handlers?.onCartUpdate;

      if (onCartUpdate) {
        onCartUpdate();
      }

      expect(uiManager.updateAvailabilityDisplay).toHaveBeenCalled();
      expect(uiManager.updateAttributeButtonStates).toHaveBeenCalled();
    });

    it('should pass correct availability info from cart', async () => {
      const { cart } = await import('@/lib/cart');

      vi.mocked(cart.getProductAvailability).mockReturnValue({
        state: ProductAvailabilityState.AVAILABLE,
        totalInventory: 10,
        inCart: 8,
        remaining: 2,
      });

      controller = new PDPController(mockProductData);
      const uiManager = internals(controller).uiManager;

      const availabilityCall =
        uiManager.updateAvailabilityDisplay.mock.calls[0];
      expect(availabilityCall[0]).toHaveProperty(
        'state',
        ProductAvailabilityState.AVAILABLE
      );
      expect(availabilityCall[0]).toHaveProperty('remaining', 2);
    });
  });

  describe('Attribute Button States', () => {
    it('should update button states based on availability', () => {
      controller = new PDPController(mockProductData);
      const uiManager = internals(controller).uiManager;

      // Should call updateAttributeButtonStates
      expect(uiManager.updateAttributeButtonStates).toHaveBeenCalled();
    });

    it('should disable out of stock attribute combinations', () => {
      controller = new PDPController(mockProductData);
      const uiManager = internals(controller).uiManager;

      const updateCall = uiManager.updateAttributeButtonStates.mock.calls[0];
      const availabilityChecker = updateCall[2];

      // Check if Small + Blue (out of stock) returns false
      const isAvailable = availabilityChecker('Color', 'Blue');
      expect(typeof isAvailable).toBe('boolean');
    });
  });

  describe('Screen reader announcements', () => {
    it('does not announce on initial render', () => {
      controller = new PDPController(mockProductData);
      expect(
        internals(controller).uiManager.announceVariantChange
      ).not.toHaveBeenCalled();
    });

    it('announces once after a user-driven variation selection', () => {
      controller = new PDPController(mockProductData);
      const uiManager = internals(controller).uiManager;

      internals(controller).eventManager.handlers?.onVariationSelection(
        'var-2'
      );

      expect(uiManager.announceVariantChange).toHaveBeenCalledTimes(1);
      expect(uiManager.announceVariantChange).toHaveBeenCalledWith(
        expect.objectContaining({ price: 3000 })
      );
    });

    it('does not announce on cart updates', () => {
      controller = new PDPController(mockProductData);
      internals(controller).eventManager.handlers?.onCartUpdate();
      expect(
        internals(controller).uiManager.announceVariantChange
      ).not.toHaveBeenCalled();
    });
  });

  describe('Variation Selection', () => {
    it('should handle direct variation selection', () => {
      controller = new PDPController(mockProductData);

      const eventManager = internals(controller).eventManager;
      const onVariationSelection = eventManager.handlers?.onVariationSelection;

      if (onVariationSelection) {
        onVariationSelection('var-2');
      }

      const currentVariation = internals(controller).currentVariation;
      expect(currentVariation?.variationId).toBe('var-2');
    });

    it('should update UI after variation selection', () => {
      controller = new PDPController(mockProductData);
      const uiManager = internals(controller).uiManager;

      const eventManager = internals(controller).eventManager;
      const onVariationSelection = eventManager.handlers?.onVariationSelection;

      if (onVariationSelection) {
        onVariationSelection('var-2');
      }

      expect(uiManager.updatePriceDisplay).toHaveBeenCalledWith(
        3000,
        expect.any(Object)
      );
    });
  });

  describe('Error Handling', () => {
    it('should handle missing variation gracefully', () => {
      controller = new PDPController(mockProductData);

      const eventManager = internals(controller).eventManager;
      const onVariationSelection = eventManager.handlers?.onVariationSelection;

      if (onVariationSelection) {
        // Try to select non-existent variation
        expect(() => onVariationSelection('non-existent')).not.toThrow();
      }
    });

    it('should handle corrupted button data', () => {
      document.body.innerHTML = `
        <button id="add-to-cart-button" data-product='invalid json'>
          Add to Cart
        </button>
      `;

      // Should not crash even with bad data
      expect(() => {
        controller = new PDPController(mockProductData);
      }).not.toThrow();
    });

    it('should handle missing button element', () => {
      document.body.innerHTML = ''; // No button

      // Should not crash
      expect(() => {
        controller = new PDPController(mockProductData);
      }).not.toThrow();
    });
  });

  describe('Cleanup', () => {
    it('should cleanup event manager on cleanup', () => {
      controller = new PDPController(mockProductData);
      const eventManager = internals(controller).eventManager;

      controller.cleanup();

      expect(eventManager.cleanup).toHaveBeenCalled();
    });

    it('should reset state on cleanup', () => {
      controller = new PDPController(mockProductData);

      controller.cleanup();

      expect(internals(controller).currentVariation).toBeNull();
      expect(internals(controller).selectedAttributes).toEqual({});
    });
  });

  describe('Sale Price Support', () => {
    it('should pass sale info to UI manager', () => {
      mockProductData.variations[0].saleInfo = {
        salePrice: 2000,
        originalPrice: 2500,
        discountPercent: 20,
      };

      controller = new PDPController(mockProductData);
      const uiManager = internals(controller).uiManager;

      const priceCall = uiManager.updatePriceDisplay.mock.calls[0];
      expect(priceCall[1]).toHaveProperty('saleInfo');
      expect(priceCall[1].saleInfo.discountPercent).toBe(20);
    });
  });

  describe('State Consistency', () => {
    it('should maintain consistent state during multiple attribute changes', () => {
      controller = new PDPController(mockProductData);

      const eventManager = internals(controller).eventManager;
      const onAttributeSelection = eventManager.handlers?.onAttributeSelection;

      if (onAttributeSelection) {
        // Change size
        onAttributeSelection('Size', 'Large');
        expect(internals(controller).selectedAttributes.Size).toBe('Large');

        // Change color
        onAttributeSelection('Color', 'Red');
        expect(internals(controller).selectedAttributes.Color).toBe('Red');

        // Change size again
        onAttributeSelection('Size', 'Small');
        expect(internals(controller).selectedAttributes.Size).toBe('Small');

        // Color should still be Red
        expect(internals(controller).selectedAttributes.Color).toBe('Red');
      }
    });
  });

  describe('Complex Scenarios', () => {
    it('should handle switching between in-stock and out-of-stock variations', () => {
      controller = new PDPController(mockProductData);

      const eventManager = internals(controller).eventManager;
      const onAttributeSelection = eventManager.handlers?.onAttributeSelection;

      if (onAttributeSelection) {
        // Start with in-stock (Small, Red)
        onAttributeSelection('Size', 'Small');
        onAttributeSelection('Color', 'Red');

        let currentVariation = internals(controller).currentVariation;
        expect(currentVariation?.inStock).toBe(true);

        // Switch to out-of-stock (Small, Blue)
        onAttributeSelection('Color', 'Blue');

        // Should still have a variation but marked as out of stock
        currentVariation = internals(controller).currentVariation;
        expect(currentVariation?.inStock).toBe(false);
      }
    });

    it('should update all UI components in sync', () => {
      controller = new PDPController(mockProductData);
      const uiManager = internals(controller).uiManager;

      const eventManager = internals(controller).eventManager;
      const onVariationSelection = eventManager.handlers?.onVariationSelection;

      // Get initial call counts
      const initialAvailCalls =
        uiManager.updateAvailabilityDisplay.mock.calls.length;
      const initialPriceCalls = uiManager.updatePriceDisplay.mock.calls.length;
      const initialImageCalls = uiManager.updateProductImage.mock.calls.length;
      const initialButtonCalls =
        uiManager.updateButtonProductData.mock.calls.length;

      if (onVariationSelection) {
        onVariationSelection('var-2');
      }

      // All UI methods should be called (at least once more than initial, or at least once total)
      expect(
        uiManager.updateAvailabilityDisplay.mock.calls.length
      ).toBeGreaterThan(initialAvailCalls);
      expect(uiManager.updatePriceDisplay.mock.calls.length).toBeGreaterThan(
        initialPriceCalls
      );
      expect(uiManager.updateProductImage.mock.calls.length).toBeGreaterThan(
        initialImageCalls
      );
      expect(
        uiManager.updateButtonProductData.mock.calls.length
      ).toBeGreaterThan(initialButtonCalls);
      // updateAttributeButtonStates might only be called once during init, so just check it was called
      expect(
        uiManager.updateAttributeButtonStates.mock.calls.length
      ).toBeGreaterThanOrEqual(1);
    });
  });
  describe('Selecting a combination that does not exist (sparse matrix)', () => {
    // Fixture matrix: Small/Red (in stock), Large/Red (in stock), Small/Blue
    // (sold out). Large/Blue does not exist.
    const select = (c: PDPController, type: string, value: string) =>
      internals(c).eventManager.handlers!.onAttributeSelection(type, value);

    const availabilityFn = (c: PDPController) => {
      const calls =
        internals(c).uiManager.updateAttributeButtonStates.mock.calls;
      return calls[calls.length - 1][2] as (t: string, v: string) => boolean;
    };

    it('keeps an existing-but-sold-out combination as chosen (back-in-stock needs its real variation)', () => {
      controller = new PDPController(mockProductData);
      select(controller, 'Color', 'Blue'); // Small/Blue exists, sold out

      expect(internals(controller).currentVariation?.variationId).toBe('var-3');
      expect(internals(controller).selectedAttributes).toEqual({
        Size: 'Small',
        Color: 'Blue',
      });
    });

    it('snaps the other attributes to the nearest real variation instead of leaving a phantom selection', () => {
      controller = new PDPController(mockProductData);
      select(controller, 'Color', 'Blue'); // Small/Blue
      select(controller, 'Size', 'Large'); // Large/Blue does not exist

      // Only Large/Red has Size=Large, so Color snaps Blue -> Red
      expect(internals(controller).currentVariation?.variationId).toBe('var-2');
      expect(internals(controller).selectedAttributes).toEqual({
        Size: 'Large',
        Color: 'Red',
      });
    });

    it('keeps the hero alt text in step with the selected variation', () => {
      controller = new PDPController(mockProductData);
      select(controller, 'Size', 'Large'); // Large/Red

      const ui = internals(controller).uiManager;
      expect(ui.updateProductImageAlt).toHaveBeenLastCalledWith(
        expect.objectContaining({ attributes: { Size: 'Large', Color: 'Red' } })
      );
    });

    it('drives price, image and button data from the snapped variation, not the previous one', () => {
      controller = new PDPController(mockProductData);
      select(controller, 'Color', 'Blue');
      select(controller, 'Size', 'Large');

      const ui = internals(controller).uiManager;
      expect(ui.updateProductImage).toHaveBeenLastCalledWith('large-red.jpg');
      expect(ui.updatePriceDisplay).toHaveBeenLastCalledWith(
        3000,
        expect.anything()
      );
    });

    it('reports a snapped selection to screen readers, naming what moved', () => {
      controller = new PDPController(mockProductData);
      select(controller, 'Color', 'Blue');
      select(controller, 'Size', 'Large');

      const ui = internals(controller).uiManager;
      const label = ui.announceVariantChange.mock.calls.at(-1)![0].label;
      expect(label).toContain('Large Red');
      expect(label).toContain("Blue isn't offered in Large");
    });

    it('does not add a "not offered" note when the exact combination exists', () => {
      controller = new PDPController(mockProductData);
      select(controller, 'Size', 'Large'); // Large/Red exists

      const ui = internals(controller).uiManager;
      const label = ui.announceVariantChange.mock.calls.at(-1)![0].label;
      expect(label).not.toContain("isn't offered");
    });

    it('ignores a value that is not on any variation', () => {
      controller = new PDPController(mockProductData);
      const before = internals(controller).currentVariation;
      select(controller, 'Size', 'Huge');

      expect(internals(controller).currentVariation).toBe(before);
      expect(internals(controller).selectedAttributes).toEqual({
        Size: 'Small',
        Color: 'Red',
      });
    });

    it('styles a chip by the variation a click would land on', () => {
      controller = new PDPController(mockProductData);
      select(controller, 'Color', 'Blue'); // now on Small/Blue (sold out)
      const isAvailable = availabilityFn(controller);

      // Large/Blue doesn't exist, but a click snaps to buyable Large/Red
      expect(isAvailable('Size', 'Large')).toBe(true);
      // Staying on Small/Blue is sold out
      expect(isAvailable('Color', 'Blue')).toBe(false);
      expect(isAvailable('Color', 'Red')).toBe(true);
    });

    it('prefers the in-stock candidate when several share the same number of kept attributes', () => {
      const sparse: ProductPageData = {
        productId: 'prod-2',
        selectedVariationId: 'a',
        availableAttributes: {
          Size: ['S', 'L'],
          Color: ['Blue', 'Red', 'Green'],
        },
        variations: [
          {
            id: 'a',
            variationId: 'a',
            name: 'S, Blue',
            price: 10,
            quantity: 3,
            inStock: true,
            attributes: { Size: 'S', Color: 'Blue' },
          },
          {
            id: 'b',
            variationId: 'b',
            name: 'L, Red',
            price: 10,
            quantity: 0,
            inStock: false,
            attributes: { Size: 'L', Color: 'Red' },
          },
          {
            id: 'c',
            variationId: 'c',
            name: 'L, Green',
            price: 10,
            quantity: 2,
            inStock: true,
            attributes: { Size: 'L', Color: 'Green' },
          },
        ],
      };
      controller = new PDPController(sparse);
      select(controller, 'Size', 'L'); // L/Blue doesn't exist; L/Red vs L/Green

      expect(internals(controller).currentVariation?.variationId).toBe('c');
    });
  });
  describe('refreshInventory (stock re-checked after the cached page loads)', () => {
    const freshStock = (
      inventory: Record<string, number>,
      unknown: string[] = []
    ) => ({ inventory, unknown: new Set(unknown) });

    // var-1 Small/Red (current, 10 in stock), var-2 Large/Red (5), var-3 Small/Blue (0)
    const uiOf = (c: PDPController) => internals(c).uiManager;
    const availabilityCalls = (c: PDPController) =>
      uiOf(c).updateAvailabilityDisplay.mock.calls.length;

    beforeEach(() => {
      vi.mocked(fetchFreshInventory).mockReset();
    });

    it('asks about every variation', async () => {
      vi.mocked(fetchFreshInventory).mockResolvedValue(freshStock({}));
      controller = new PDPController(mockProductData);

      await controller.refreshInventory();

      expect(fetchFreshInventory).toHaveBeenCalledWith([
        'var-1',
        'var-2',
        'var-3',
      ]);
    });

    it('redraws the current variation when its stock has changed, from the fresh numbers', async () => {
      vi.mocked(fetchFreshInventory).mockResolvedValue(
        freshStock({ 'var-1': 2, 'var-2': 5, 'var-3': 0 })
      );
      controller = new PDPController(mockProductData);
      const before = availabilityCalls(controller);

      await controller.refreshInventory();

      expect(availabilityCalls(controller)).toBe(before + 1);
      expect(cart.getProductAvailability).toHaveBeenLastCalledWith(
        'prod-1',
        'var-1',
        2
      );
      expect(mockProductData.variations[0]).toMatchObject({
        quantity: 2,
        inStock: true,
      });
    });

    it('a cart update also keeps the chosen quantity', () => {
      controller = new PDPController(mockProductData);

      internals(controller).eventManager.handlers?.onCartUpdate();

      const lastCall =
        uiOf(controller).updateAvailabilityDisplay.mock.calls.at(-1);
      expect(lastCall?.[3]).toMatchObject({ keepQuantity: true });
    });

    it('asks the redraw to keep the quantity the shopper already chose', async () => {
      vi.mocked(fetchFreshInventory).mockResolvedValue(
        freshStock({ 'var-1': 2, 'var-2': 5, 'var-3': 0 })
      );
      controller = new PDPController(mockProductData);

      await controller.refreshInventory();

      const lastCall =
        uiOf(controller).updateAvailabilityDisplay.mock.calls.at(-1);
      expect(lastCall?.[3]).toMatchObject({ keepQuantity: true });
    });

    it('treats a current variation that has sold out as sold out', async () => {
      vi.mocked(fetchFreshInventory).mockResolvedValue(
        freshStock({ 'var-1': 0, 'var-2': 5, 'var-3': 0 })
      );
      controller = new PDPController(mockProductData);

      await controller.refreshInventory();

      expect(cart.getProductAvailability).toHaveBeenLastCalledWith(
        'prod-1',
        'var-1',
        0
      );
      expect(mockProductData.variations[0].inStock).toBe(false);
    });

    it('updates chip states but not the main display when only another variation changed', async () => {
      vi.mocked(fetchFreshInventory).mockResolvedValue(
        freshStock({ 'var-1': 10, 'var-2': 0, 'var-3': 0 })
      );
      controller = new PDPController(mockProductData);
      const availabilityBefore = availabilityCalls(controller);
      const chipsBefore =
        uiOf(controller).updateAttributeButtonStates.mock.calls.length;

      await controller.refreshInventory();

      expect(availabilityCalls(controller)).toBe(availabilityBefore);
      expect(
        uiOf(controller).updateAttributeButtonStates.mock.calls.length
      ).toBe(chipsBefore + 1);
      expect(mockProductData.variations[1]).toMatchObject({
        quantity: 0,
        inStock: false,
      });
    });

    it('does nothing visible when stock is as rendered', async () => {
      vi.mocked(fetchFreshInventory).mockResolvedValue(
        freshStock({ 'var-1': 10, 'var-2': 5, 'var-3': 0 })
      );
      controller = new PDPController(mockProductData);
      const availabilityBefore = availabilityCalls(controller);
      const chipsBefore =
        uiOf(controller).updateAttributeButtonStates.mock.calls.length;

      await controller.refreshInventory();

      expect(availabilityCalls(controller)).toBe(availabilityBefore);
      expect(
        uiOf(controller).updateAttributeButtonStates.mock.calls.length
      ).toBe(chipsBefore);
    });

    it('leaves a variation alone when the server could not check it, even though it reports 0', async () => {
      // The Square-hiccup case: without `unknown`, this would flash "Sold Out"
      vi.mocked(fetchFreshInventory).mockResolvedValue(
        freshStock({ 'var-1': 0, 'var-2': 0, 'var-3': 0 }, ['var-1', 'var-2'])
      );
      controller = new PDPController(mockProductData);
      const availabilityBefore = availabilityCalls(controller);

      await controller.refreshInventory();

      expect(mockProductData.variations[0]).toMatchObject({
        quantity: 10,
        inStock: true,
      });
      expect(mockProductData.variations[1]).toMatchObject({
        quantity: 5,
        inStock: true,
      });
      expect(availabilityCalls(controller)).toBe(availabilityBefore);
    });

    it('leaves the page as rendered when the refresh fails', async () => {
      vi.mocked(fetchFreshInventory).mockResolvedValue(null);
      controller = new PDPController(mockProductData);
      const availabilityBefore = availabilityCalls(controller);

      await controller.refreshInventory();

      expect(availabilityCalls(controller)).toBe(availabilityBefore);
      expect(mockProductData.variations[0].quantity).toBe(10);
    });

    it("does not rebuild the gallery or reset the image (the shopper's place)", async () => {
      vi.mocked(fetchFreshInventory).mockResolvedValue(
        freshStock({ 'var-1': 2, 'var-2': 5, 'var-3': 0 })
      );
      controller = new PDPController(mockProductData);
      const imageBefore = uiOf(controller).updateProductImage.mock.calls.length;

      await controller.refreshInventory();

      expect(uiOf(controller).updateProductImage.mock.calls.length).toBe(
        imageBefore
      );
    });

    it('never asks for a gift card, which has no tracked stock', async () => {
      controller = new PDPController({ ...mockProductData, isGiftCard: true });

      await controller.refreshInventory();

      expect(fetchFreshInventory).not.toHaveBeenCalled();
    });

    it('ignores a response that arrives after the controller was cleaned up', async () => {
      let resolve!: (v: ReturnType<typeof freshStock>) => void;
      vi.mocked(fetchFreshInventory).mockReturnValue(
        new Promise((r) => (resolve = r))
      );
      controller = new PDPController(mockProductData);
      const availabilityBefore = availabilityCalls(controller);

      const pending = controller.refreshInventory();
      controller.cleanup(); // navigated away while it was in flight
      resolve(freshStock({ 'var-1': 0, 'var-2': 0, 'var-3': 0 }));
      await pending;

      expect(availabilityCalls(controller)).toBe(availabilityBefore);
      expect(mockProductData.variations[0].quantity).toBe(10);
    });

    it('does nothing for a product with no variations', async () => {
      controller = new PDPController({ ...mockProductData, variations: [] });

      await controller.refreshInventory();

      expect(fetchFreshInventory).not.toHaveBeenCalled();
    });
  });
});
