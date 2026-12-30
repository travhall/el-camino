// src/lib/cart/index.ts - COMPLETE FIXED VERSION
import type { CartItem, CartEvent, CartState } from './types';
import type { ProductAvailabilityInfo, SaleInfo } from '../square/types';
import { ProductAvailabilityState, getAvailabilityInfo } from '../square/types';
import { logger } from '@/lib/logger';

// Fetch bulk inventory via API endpoint — keeps Square credentials server-side only
async function fetchBulkInventory(
  variationIds: string[]
): Promise<Record<string, number>> {
  if (variationIds.length === 0) return {};
  try {
    const params = new URLSearchParams({
      variationIds: variationIds.join(','),
    });
    const res = await fetch(`/api/batch-inventory?${params}`);
    if (!res.ok) throw new Error(`Inventory API error: ${res.status}`);
    const data = await res.json();
    return data.success ? (data.stockLevels as Record<string, number>) : {};
  } catch (err) {
    console.error('[Cart] Failed to fetch bulk inventory:', err);
    return {};
  }
}

const CART_STORAGE_KEY = 'cart';
const VIEW_TRANSITION_EVENT = 'astro:after-swap';
const PAGE_LOAD_EVENT = 'astro:page-load';
const DOM_READY_DELAY = 50;

// ❌ REMOVED: Frontend Square client - this was causing CORS errors
// const squareClient = new Client({
//   accessToken: "[removed - server-side only]",
//   environment: Environment.Sandbox,
//   squareVersion: "2024-02-28",
// });

/**
 * What `/api/sale-info` said about one variation: a SaleInfo, `null` for "not on
 * sale", or `undefined` when there is no answer (request failed, or the response
 * did not mention the variation). Only a real answer may change what the cart
 * holds; no answer keeps what is there.
 */
type FetchedSaleInfo = SaleInfo | null | undefined;

function resolveSaleInfo(
  fetched: FetchedSaleInfo,
  held: SaleInfo | undefined
): SaleInfo | undefined {
  return fetched === undefined ? held : (fetched ?? undefined);
}

/**
 * Brings a held line up to what the server said. A `price` of `undefined` means
 * the catalog named none (a variable-price gift card), so the held one stays.
 */
function applyFetched(
  item: CartItem,
  fetched: FetchedSaleInfo,
  price: number | undefined
): void {
  if (price !== undefined) item.price = price;
  const next = resolveSaleInfo(fetched, item.saleInfo);
  if (next) item.saleInfo = next;
  else delete item.saleInfo;
}

class CartManager {
  private static instance: CartManager;
  private items: Map<string, CartItem>;
  private storage: Storage | null;
  private initialized: boolean;
  private updateQueue: Array<() => void>;
  private isProcessing: boolean;
  private addItemInFlight: Set<string>;
  private saleInfoGeneration = 0;

  private constructor() {
    this.items = new Map();
    this.storage = typeof window !== 'undefined' ? window.localStorage : null;
    this.initialized = false;
    this.updateQueue = [];
    this.isProcessing = false;
    this.addItemInFlight = new Set();

    if (typeof window !== 'undefined') {
      this.init();
      this.setupEventHandlers();
    }
  }

  static getInstance(): CartManager {
    if (!CartManager.instance) {
      CartManager.instance = new CartManager();
    }
    return CartManager.instance;
  }

  private init(): void {
    if (this.initialized) return;
    this.loadCart();
    this.initialized = true;
    this.queueUpdate(() =>
      this.dispatchCartEvent('cartUpdated', { cartState: this.getState() })
    );
  }

  private queueUpdate(update: () => void): void {
    this.updateQueue.push(update);
    this.processUpdateQueue();
  }

  private async processUpdateQueue(): Promise<void> {
    if (this.isProcessing || this.updateQueue.length === 0) return;

    this.isProcessing = true;
    await new Promise((resolve) => setTimeout(resolve, DOM_READY_DELAY));

    while (this.updateQueue.length > 0) {
      const update = this.updateQueue.shift();
      if (update) {
        try {
          update();
        } catch (error) {
          console.error('Error processing update:', error);
        }
      }
    }

    this.isProcessing = false;
  }

  private setupEventHandlers(): void {
    if (typeof window === 'undefined') return;

    const handleStateUpdate = () => {
      this.queueUpdate(() => {
        this.loadCart();
        this.dispatchCartEvent('cartUpdated', { cartState: this.getState() });
      });
    };

    window.addEventListener(VIEW_TRANSITION_EVENT, handleStateUpdate);
    window.addEventListener(PAGE_LOAD_EVENT, handleStateUpdate);

    /* v8 ignore next 5 */
    if (import.meta.hot) {
      import.meta.hot.dispose(() => {
        window.removeEventListener(VIEW_TRANSITION_EVENT, handleStateUpdate);
        window.removeEventListener(PAGE_LOAD_EVENT, handleStateUpdate);
      });
    }
  }

  private loadCart(): void {
    if (!this.storage) {
      console.error('Storage not available');
      return;
    }

    try {
      const savedCart = this.storage.getItem(CART_STORAGE_KEY);

      if (!savedCart) {
        return;
      }

      const items = JSON.parse(savedCart);

      // Clear existing items and add loaded ones
      this.items.clear();

      if (Array.isArray(items)) {
        items.forEach((item: CartItem) => {
          if (item && item.id && item.quantity > 0) {
            // Create compound key for each item
            const itemKey = `${item.id}:${item.variationId}`;
            this.items.set(itemKey, item);
          }
        });
      } else {
        console.warn('Saved cart is not an array:', items);
      }

      logger.debug(`Cart now has ${this.items.size} items after loading`);

      // Fetch sale info for all items after loading - dispatch event when complete
      if (this.items.size > 0) {
        this.saleInfoGeneration++;
        this.fetchSaleInfoForCartItems();
      }
    } catch (error) {
      console.error('Error loading cart:', error);
      this.items.clear();
    }
  }

  /**
   * Fetch sale pricing information for all items in the cart
   */
  private async fetchSaleInfoForCartItems(): Promise<void> {
    if (this.items.size === 0) return;
    const myGeneration = this.saleInfoGeneration; // capture before any yield

    try {
      const variationIds = Array.from(this.items.values()).map(
        (item) => item.variationId
      );

      const response = await fetch('/api/sale-info', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ variationIds }),
      });
      if (this.saleInfoGeneration !== myGeneration) return; // stale — bail

      if (!response.ok) {
        console.warn('Failed to fetch sale info:', response.status);
        return;
      }

      const data = await response.json();
      if (this.saleInfoGeneration !== myGeneration) return; // stale — bail

      if (data.success && data.saleInfo) {
        // Update cart items with sale info
        let updated = false;
        for (const [itemKey, item] of this.items.entries()) {
          // Only an entry for this variation is an answer. `null` means the
          // server says it is not on sale, so a saleInfo held here is stale.
          if (!(item.variationId in data.saleInfo)) continue;
          const saleInfo: SaleInfo | null = data.saleInfo[item.variationId];
          const before = item.saleInfo?.salePrice || item.price;
          // Checkout charges the catalog price of the moment, not the one
          // stored when the line was added
          const price: number = data.prices?.[item.variationId] ?? item.price;
          const now = saleInfo?.salePrice || price;
          // Only this refresh sees both prices, so the cart page relies on it
          // to say a line got cheaper after it was added
          if (now < before) item.priceDropped = true;
          else if (now > before) delete item.priceDropped;
          if (price !== item.price) {
            item.price = price;
            updated = true;
          }
          if (saleInfo) {
            item.saleInfo = saleInfo;
            this.items.set(itemKey, item);
            updated = true;
          } else if (item.saleInfo) {
            delete item.saleInfo;
            this.items.set(itemKey, item);
            updated = true;
          }
        }

        // Save cart if any items were updated with sale info
        if (updated) {
          if (this.saleInfoGeneration !== myGeneration) return; // final guard before saveCart
          this.saveCart();
          // Dispatch event to trigger UI refresh with sale pricing
          this.dispatchCartEvent('cartUpdated', { cartState: this.getState() });
        }
      }
    } catch (error) {
      console.warn('Error fetching sale info for cart items:', error);
    }
  }

  private saveCart(): void {
    if (!this.storage) {
      console.error('Storage not available');
      return;
    }

    try {
      const items = Array.from(this.items.values());

      // Create deep clone to avoid reference issues
      const itemsToSave = items.map((item) => ({ ...item }));

      // Serialize and save
      const serialized = JSON.stringify(itemsToSave);
      this.storage.setItem(CART_STORAGE_KEY, serialized);

      // Note: callers are responsible for dispatching cartUpdated after saveCart()
    } catch (error) {
      console.error('Error saving cart:', error);

      // Fallback - try saving without extra data if the serialization failed
      try {
        const simpleItems = Array.from(this.items.values()).map((item) => ({
          id: item.id,
          variationId: item.variationId,
          catalogObjectId: item.catalogObjectId,
          title: item.title,
          price: item.price,
          quantity: item.quantity,
          variationName: item.variationName,
        }));

        this.storage.setItem(CART_STORAGE_KEY, JSON.stringify(simpleItems));
      } catch (fallbackError) {
        console.error('Critical error saving cart:', fallbackError);
      }
    }
  }

  private dispatchCartEvent(
    type: CartEvent['type'],
    detail?: CartEvent['detail']
  ): void {
    if (typeof window === 'undefined') return;

    const event = new CustomEvent(type, {
      detail,
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(event);
  }

  public getState(): CartState {
    return {
      items: this.getItems(),
      total: this.getTotal(),
      itemCount: this.getItemCount(),
    };
  }

  public getItems(): CartItem[] {
    return Array.from(this.items.values());
  }

  public getTotal(): number {
    return Array.from(this.items.values()).reduce((total, item) => {
      // Use sale price if available, otherwise use regular price
      const effectivePrice = item.saleInfo?.salePrice ?? item.price;
      return total + effectivePrice * item.quantity;
    }, 0);
  }

  public getItemCount(): number {
    return Array.from(this.items.values()).reduce(
      (total, item) => total + item.quantity,
      0
    );
  }

  public getVariationQuantity(productId: string, variationId: string): number {
    const itemKey = `${productId}:${variationId}`;
    const item = this.items.get(itemKey);
    return item?.quantity || 0;
  }

  public getRemainingQuantity(
    productId: string,
    variationId: string,
    totalAvailable: number
  ): number {
    const inCart = this.getVariationQuantity(productId, variationId);
    return Math.max(0, totalAvailable - inCart);
  }

  /**
   * Get availability information for a product variation including cart state
   * @param productId Product ID
   * @param variationId Variation ID
   * @param totalInventory Total inventory available from Square API
   * @returns ProductAvailabilityInfo with current state
   */
  public getProductAvailability(
    productId: string,
    variationId: string,
    totalInventory: number
  ): ProductAvailabilityInfo {
    const inCart = this.getVariationQuantity(productId, variationId);
    return getAvailabilityInfo(totalInventory, inCart);
  }

  /**
   * Get availability state only (without full info object)
   * @param productId Product ID
   * @param variationId Variation ID
   * @param totalInventory Total inventory available from Square API
   * @returns ProductAvailabilityState
   */
  public getProductAvailabilityState(
    productId: string,
    variationId: string,
    totalInventory: number
  ): ProductAvailabilityState {
    const info = this.getProductAvailability(
      productId,
      variationId,
      totalInventory
    );
    return info.state;
  }

  /**
   * Check if a product can be added to cart based on current availability
   * @param productId Product ID
   * @param variationId Variation ID
   * @param totalInventory Total inventory available
   * @param requestedQuantity Quantity trying to add (default: 1)
   * @returns boolean indicating if add is allowed
   */
  public canAddToCart(
    productId: string,
    variationId: string,
    totalInventory: number,
    requestedQuantity: number = 1
  ): boolean {
    const info = this.getProductAvailability(
      productId,
      variationId,
      totalInventory
    );

    // Can't add if out of stock
    if (info.state === ProductAvailabilityState.OUT_OF_STOCK) {
      return false;
    }

    // Can't add if all available items are already in cart
    if (info.state === ProductAvailabilityState.ALL_IN_CART) {
      return false;
    }

    // Check if requested quantity would exceed remaining
    return requestedQuantity <= info.remaining;
  }

  /**
   * Get the maximum quantity that can be added to cart right now
   * @param productId Product ID
   * @param variationId Variation ID
   * @param totalInventory Total inventory available
   * @returns maximum addable quantity
   */
  public getMaxAddableQuantity(
    productId: string,
    variationId: string,
    totalInventory: number
  ): number {
    const info = this.getProductAvailability(
      productId,
      variationId,
      totalInventory
    );
    return Math.max(0, info.remaining);
  }

  /**
   * ✅ FIXED: Use backend API instead of direct Square API calls
   */
  public async addItem(
    item: CartItem
  ): Promise<{ success: boolean; message?: string }> {
    /* v8 ignore next 3 */
    if (!this.initialized) {
      this.init();
    }

    let itemKey: string | undefined;

    try {
      itemKey = `${item.id}:${item.variationId}`;
      if (this.addItemInFlight.has(itemKey)) {
        return { success: false, message: 'Add already in progress' };
      }
      this.addItemInFlight.add(itemKey);

      const requestedQuantity =
        item.quantity && item.quantity > 0 ? item.quantity : 1;

      // Fetch inventory and sale info in parallel to reduce latency
      // Skip inventory check for gift cards — they are always in stock
      const isGiftCard = !!item.isGiftCard;

      const [inventoryResult, saleInfoResult] = await Promise.allSettled([
        isGiftCard
          ? Promise.resolve(99) // Gift cards: treat as always in stock
          : fetch(`/api/check-inventory?variationId=${item.variationId}`)
              .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
              .then((data) => (data.success ? data.quantity || 0 : 0)),
        fetch('/api/sale-info', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ variationIds: [item.variationId] }),
        })
          .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
          // saleInfo: undefined = the server gave no answer for this
          // variation; null = it answered "not on sale".
          .then((data) => ({
            saleInfo: (data.success &&
            data.saleInfo &&
            item.variationId in data.saleInfo
              ? data.saleInfo[item.variationId]
              : undefined) as FetchedSaleInfo,
            price: data.prices?.[item.variationId] as number | undefined,
          })),
      ]);

      const availableQuantity =
        inventoryResult.status === 'fulfilled' ? inventoryResult.value : 0;
      const fetched =
        saleInfoResult.status === 'fulfilled'
          ? saleInfoResult.value
          : undefined;
      const fetchedSaleInfo: FetchedSaleInfo = fetched?.saleInfo;
      // The page that offered the item may be a few minutes old
      const price = fetched?.price ?? item.price;

      if (inventoryResult.status === 'rejected') {
        console.warn(
          'Inventory check failed, proceeding with add:',
          inventoryResult.reason
        );
      }

      // Only block completely out of stock items
      if (availableQuantity <= 0) {
        return {
          success: false,
          message: 'This item is out of stock',
        };
      }

      // Check if this specific variation is already in the cart
      const existingItem = this.items.get(itemKey);

      // Calculate current cart quantity and new total
      const currentCartQty = existingItem?.quantity || 0;
      const newTotalQty = currentCartQty + requestedQuantity;

      logger.debug(
        `Current quantity in cart: ${currentCartQty}, Adding: ${requestedQuantity}, New total would be: ${newTotalQty}, Available: ${availableQuantity}`
      );

      // Check if adding would exceed available inventory
      if (newTotalQty > availableQuantity) {
        // If we're already at max, return error
        if (currentCartQty >= availableQuantity) {
          return {
            success: false,
            message: `You already have the maximum available quantity (${currentCartQty}) in your cart`,
          };
        }

        // Otherwise add what we can
        const possibleToAdd = availableQuantity - currentCartQty;

        if (existingItem) {
          existingItem.quantity = availableQuantity;
          applyFetched(existingItem, fetchedSaleInfo, fetched?.price);
          this.items.set(itemKey, existingItem);
        } else {
          const newItem = {
            ...item,
            price,
            quantity: possibleToAdd,
            saleInfo: resolveSaleInfo(fetchedSaleInfo, item.saleInfo),
          };
          this.items.set(itemKey, newItem);
        }

        this.saveCart();
        this.dispatchCartEvent('itemAdded', { item });
        this.dispatchCartEvent('cartUpdated', { cartState: this.getState() });

        return {
          success: true,
          message: `Added ${possibleToAdd} to cart (maximum available)`,
        };
      }

      // Normal flow - add or update with requested quantity
      if (existingItem) {
        existingItem.quantity = newTotalQty;
        applyFetched(existingItem, fetchedSaleInfo, fetched?.price);
        this.items.set(itemKey, existingItem);
      } else {
        const newItem = {
          ...item,
          price,
          catalogObjectId: item.catalogObjectId || item.id,
          quantity: requestedQuantity,
          saleInfo: resolveSaleInfo(fetchedSaleInfo, item.saleInfo),
        };
        this.items.set(itemKey, newItem);
      }

      this.saveCart();
      this.dispatchCartEvent('itemAdded', { item });
      this.dispatchCartEvent('cartUpdated', { cartState: this.getState() });

      return {
        success: true,
        message:
          requestedQuantity === 1
            ? 'Added to cart'
            : `Added ${requestedQuantity} to cart`,
      };
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : String(error);
      console.error(`Error adding item to cart:`, error);
      return {
        success: false,
        message: `Error adding item to cart: ${errorMessage}`,
      };
    } finally {
      if (itemKey) this.addItemInFlight.delete(itemKey);
    }
  }

  /**
   * Fetch sale info for a single item and update it in the cart
   */
  public removeItem(id: string): void {
    const item = this.items.get(id);

    if (item) {
      this.items.delete(id);
      // Persist immediately — queueUpdate's setTimeout delay must not gate the
      // localStorage write, or a navigation within that window (e.g. clicking
      // a link right after removing an item) tears down the pending timer and
      // the removal is silently lost, reappearing on the next page load.
      this.saveCart();
      this.queueUpdate(() => {
        this.dispatchCartEvent('itemRemoved', { item });
        this.dispatchCartEvent('cartUpdated', { cartState: this.getState() });
      });
    }
  }

  /** Put a line at a place in the list, as when a removal is undone. */
  public moveItem(id: string, index: number): void {
    const item = this.items.get(id);
    if (!item) return;

    const entries = Array.from(this.items).filter(([key]) => key !== id);
    entries.splice(index, 0, [id, item]);
    this.items = new Map(entries);
    this.saveCart();
    this.queueUpdate(() => {
      this.dispatchCartEvent('cartUpdated', { cartState: this.getState() });
    });
  }

  public async updateQuantity(
    id: string,
    quantity: number
  ): Promise<{ success: boolean; message?: string }> {
    const item = this.items.get(id);
    if (!item) {
      return { success: false, message: 'Item not found in cart' };
    }

    // An emptied quantity field parses to NaN, which would be stored as null
    // and dropped on the next load
    if (!Number.isFinite(quantity)) {
      return { success: false, message: 'Invalid quantity' };
    }

    if (quantity <= 0) {
      this.removeItem(id);
      return { success: true };
    }
    item.quantity = quantity;
    this.items.set(id, item);
    // Persist immediately — see removeItem() for why the save can't wait on
    // queueUpdate's debounce.
    this.saveCart();
    this.queueUpdate(() => {
      this.dispatchCartEvent('cartUpdated', { cartState: this.getState() });
    });

    return { success: true };
  }

  public async validateCart(): Promise<{ success: boolean; message?: string }> {
    try {
      const items = this.getItems();
      if (items.length === 0) {
        return { success: true };
      }

      // Get all variation IDs
      const variationIds = items.map((item) => item.variationId);

      // Check inventory via API — server-side only, no direct Square SDK in client
      const stockLevels = await fetchBulkInventory(variationIds);

      let cartUpdated = false;
      let removedItems: string[] = [];
      let adjustedItems: Array<{
        name: string;
        oldQty: number;
        newQty: number;
      }> = [];

      // Check each item
      for (const item of items) {
        const availableQuantity = stockLevels[item.variationId] || 0;
        const itemKey = `${item.id}:${item.variationId}`;

        if (availableQuantity <= 0) {
          // Remove out of stock items
          this.removeItem(itemKey);
          removedItems.push(item.title);
          cartUpdated = true;
        } else if (item.quantity > availableQuantity) {
          // Adjust quantities to match available stock
          adjustedItems.push({
            name: item.title,
            oldQty: item.quantity,
            newQty: availableQuantity,
          });

          item.quantity = availableQuantity;
          this.items.set(itemKey, item);
          cartUpdated = true;
        }
      }

      if (cartUpdated) {
        this.saveCart();
        this.dispatchCartEvent('cartUpdated', { cartState: this.getState() });
      }

      // Generate message
      let message = '';
      if (removedItems.length > 0) {
        message += `Removed out-of-stock item${
          removedItems.length > 1 ? 's' : ''
        }: ${removedItems.join(', ')}. `;
      }
      if (adjustedItems.length > 0) {
        message += `Adjusted quantities for: ${adjustedItems
          .map((i) => `${i.name} (${i.oldQty} → ${i.newQty})`)
          .join(', ')}. `;
      }

      return {
        success: true,
        message: message.length > 0 ? message : undefined,
      };
    } catch (error) {
      console.error('Error validating cart:', error);
      return {
        success: false,
        message: 'Failed to validate cart',
      };
    }
  }

  /**
   * Reconcile local cart state against the server's authoritative surviving
   * item list (returned by /api/create-checkout when it drops out-of-stock
   * items or clamps quantities). Removes items absent from the server list
   * and clamps quantities to match, then dispatches a single `cartUpdated`
   * DOM event if anything changed — never one event per mutated item.
   */
  public reconcileWithServerCart(
    survivingItems: { variationId: string; quantity: number }[]
  ): void {
    const survivingQuantities = new Map(
      survivingItems.map((item) => [item.variationId, item.quantity])
    );

    let changed = false;

    for (const [key, item] of this.items) {
      const serverQuantity = survivingQuantities.get(item.variationId);

      if (serverQuantity === undefined) {
        this.items.delete(key);
        changed = true;
      } else if (item.quantity !== serverQuantity) {
        this.items.set(key, { ...item, quantity: serverQuantity });
        changed = true;
      }
    }

    if (changed) {
      this.saveCart();
      this.dispatchCartEvent('cartUpdated', { cartState: this.getState() });
    }
  }

  public clear(): void {
    this.items.clear();
    // Persist immediately — see removeItem() for why the save can't wait on
    // queueUpdate's debounce.
    this.saveCart();
    this.queueUpdate(() => {
      this.dispatchCartEvent('cartCleared');
      this.dispatchCartEvent('cartUpdated', { cartState: this.getState() });
    });
  }

  public forceRefresh(): void {
    this.queueUpdate(() => {
      this.loadCart();
      this.dispatchCartEvent('cartUpdated', { cartState: this.getState() });
    });
  }
}

export const cart = CartManager.getInstance();

/* v8 ignore next 5 */
if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    CartManager.getInstance().forceRefresh();
  });
}
