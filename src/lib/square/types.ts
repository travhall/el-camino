// /src/lib/square/types.ts

import type { AppError } from './errorUtils';
import type { CatalogCustomAttributeValue } from 'square-legacy';

export interface Money {
  amount: number; // Always in cents
  currency: string;
}

export interface Product {
  id: string;
  catalogObjectId: string;
  variationId: string;
  title: string;
  description?: string;
  image: string;
  images?: string[]; // All product images (index 0 === image above)
  price: number; // For backward compatibility
  url: string;
  variations?: ProductVariation[];
  selectedVariationId?: string;
  brand?: string;
  unit?: string;
  // SKU fields for content creator friendliness
  sku?: string; // Primary product SKU (from default variation)
  humanReadableSku?: string; // Content-creator friendly identifier
  // New: Available attributes for this product
  availableAttributes?: Record<string, string[]>;
  // Category membership
  categories?: string[]; // Array of Square category IDs
  reportingCategoryId?: string; // Square reporting category ID
  isGiftCard?: boolean; // Physical gift card — set via Square custom attribute, not category name
}

export interface ProductData {
  id: string;
  catalogObjectId: string;
  variationId: string;
  title: string;
  price: number;
  image?: string;
  unit?: string;
  variationName?: string;
  quantity?: number;
}

export type SquareMoneyObject = {
  amount?: string | number | bigint | null;
  currency?: string;
};

export interface OrderDetails {
  id: string;
  status: string;
  totalMoney: Money;
  lineItems: Array<{
    name: string;
    quantity: string;
    totalMoney: Money;
  }>;
}

export interface SquareProduct {
  id: string;
  catalogObjectId: string;
  variationId: string;
  name: string;
  description?: string;
  priceMoney: Money;
  imageUrl?: string;
}

export interface SaleInfo {
  salePrice: number; // Sale price in dollars (e.g., 19.99)
  originalPrice: number; // Original price in dollars (e.g., 29.99)
  discountPercent: number; // Calculated discount percentage (e.g., 33)
  saleEndDate?: string; // Optional ISO date string (e.g., "2025-12-31")
}

// The `square-legacy` SDK already types CatalogObject.customAttributeValues
// as Record<string, CatalogCustomAttributeValue> (see
// square-legacy/api/types/CatalogCustomAttributeValue.d.ts) — it is not
// actually untyped in the SDK, despite appearances from the ad-hoc `as any`
// casts scattered across this codebase. Re-using the SDK's own type here
// (rather than hand-rolling a duplicate) means it stays accurate if Square
// adds fields, instead of silently drifting out of sync.
export type SquareCatalogCustomAttributeValue = CatalogCustomAttributeValue;
export type SquareCatalogCustomAttributes = Record<
  string,
  CatalogCustomAttributeValue
>;

export interface ProductVariation {
  id: string;
  variationId: string;
  name: string;
  price: number;
  inStock?: boolean; // Add this
  quantity?: number; // Add this
  image?: string; // Primary (first) image URL for this variation
  images?: string[]; // All image URLs for this variation (index 0 === image above)
  unit?: string; // Add this
  sku?: string; // SKU for this specific variation
  attributes?: Record<string, string>; // Add this
  saleInfo?: SaleInfo; // Sale pricing information
}

export interface InventoryStatus {
  isOutOfStock: boolean;
  hasLimitedOptions: boolean;
  totalQuantity?: number;
  error?: boolean;
}

export interface ProductWithInventory extends Product {
  inventoryStatus?: InventoryStatus;
}

export interface VariationSelectionState {
  selectedAttributes: Record<string, string>;
  availableAttributes: Record<string, string[]>;
  currentVariation?: ProductVariation;
}

export interface VariationConfig {
  attributeMappings: Record<number, string[]>;
  displayNames: Record<string, string>;
}

export interface SquareApiConfig {
  accessToken: string;
  locationId: string;
  environment: 'sandbox' | 'production';
  version: string;
}

export interface SquareApiResponse<T> {
  success: boolean;
  data?: T;
  error?: {
    code: string;
    message: string;
    details?: Record<string, unknown>;
  };
}

export interface OrderRequest {
  idempotencyKey: string;
  order: {
    lineItems: Array<{
      quantity: string;
      catalogObjectId: string;
      itemType: string;
    }>;
    locationId: string;
  };
}

export interface PaymentLinkResult {
  checkoutUrl: string;
  orderId: string;
}

/**
 * Represents a category in the Square catalog
 */
export interface Category {
  id: string;
  name: string;
  slug: string;
  isTopLevel: boolean;
  parentCategoryId?: string;
  rootCategoryId?: string;
  rawOrder?: number; // Any potential ordering field from API
}

/**
 * Represents a hierarchical structure of categories
 * with top-level categories as parents and their subcategories
 */
export interface CategoryHierarchy {
  category: Category;
  subcategories: Category[];
}

/**
 * Represents a product with its category information
 */
export interface ProductWithCategory extends Product {
  categories?: string[]; // Array of category IDs
  reportingCategoryId?: string; // ID of the reporting category
}

/**
 * Raw category data from Square API
 */
export interface SquareCategoryData {
  name: string;
  categoryType: string;
  parentCategory?: {
    id?: string;
    ordinal: string;
  };
  isTopLevel?: boolean;
  onlineVisibility?: boolean;
  rootCategory?: string;
}

/**
 * Result from category hierarchy fetch operation
 */
export interface CategoryResult {
  success: boolean;
  categories: CategoryHierarchy[];
  error?: string;
}

/**
 * Product availability state enum for consistent state management
 */
export enum ProductAvailabilityState {
  OUT_OF_STOCK = 'out_of_stock', // Total inventory = 0
  ALL_IN_CART = 'all_in_cart', // Remaining = 0, total > 0
  AVAILABLE = 'available', // Remaining > 0
}

/**
 * Product availability information
 */
export interface ProductAvailabilityInfo {
  state: ProductAvailabilityState;
  totalInventory: number;
  inCart: number;
  remaining: number;
}

/**
 * Determine product availability state based on inventory and cart quantities
 * @param totalInventory Total inventory available
 * @param inCart Quantity currently in cart
 * @returns ProductAvailabilityState
 */
export function getAvailabilityState(
  totalInventory: number,
  inCart: number
): ProductAvailabilityState {
  if (totalInventory === 0) {
    return ProductAvailabilityState.OUT_OF_STOCK;
  }

  const remaining = totalInventory - inCart;
  if (remaining === 0) {
    return ProductAvailabilityState.ALL_IN_CART;
  }

  return ProductAvailabilityState.AVAILABLE;
}

/**
 * Get complete availability information for a product variation
 * @param totalInventory Total inventory available
 * @param inCart Quantity currently in cart
 * @returns ProductAvailabilityInfo
 */
export function getAvailabilityInfo(
  totalInventory: number,
  inCart: number
): ProductAvailabilityInfo {
  const remaining = Math.max(0, totalInventory - inCart);
  const state = getAvailabilityState(totalInventory, inCart);

  return {
    state,
    totalInventory,
    inCart,
    remaining,
  };
}

/**
 * Get appropriate button text based on availability state
 * @param state ProductAvailabilityState
 * @returns Button text string
 */
export function getButtonText(state: ProductAvailabilityState): string {
  switch (state) {
    case ProductAvailabilityState.OUT_OF_STOCK:
      return 'Out of Stock';
    case ProductAvailabilityState.ALL_IN_CART:
      return 'All in Cart';
    case ProductAvailabilityState.AVAILABLE:
      return 'Add to Cart';
    default:
      return 'Add to Cart';
  }
}

/**
 * Get appropriate status message based on availability state
 * @param info ProductAvailabilityInfo
 * @returns Status message string
 */
export function getStatusMessage(info: ProductAvailabilityInfo): string {
  switch (info.state) {
    case ProductAvailabilityState.OUT_OF_STOCK:
      return 'Out of Stock';
    case ProductAvailabilityState.ALL_IN_CART:
      return `${info.inCart} in cart`;
    case ProductAvailabilityState.AVAILABLE:
      return info.remaining === 1
        ? '1 remaining'
        : `${info.remaining} remaining`;
    default:
      return '';
  }
}

/**
 * Determine if add to cart button should be disabled
 * @param state ProductAvailabilityState
 * @returns boolean
 */
export function isButtonDisabled(state: ProductAvailabilityState): boolean {
  return (
    state === ProductAvailabilityState.OUT_OF_STOCK ||
    state === ProductAvailabilityState.ALL_IN_CART
  );
}

/**
 * Get default quantity for quantity input based on availability state
 * @param state ProductAvailabilityState
 * @returns default quantity number
 */
export function getDefaultQuantity(state: ProductAvailabilityState): number {
  return state === ProductAvailabilityState.AVAILABLE ? 1 : 0;
}

/**
 * Get maximum allowed quantity for quantity input
 * @param info ProductAvailabilityInfo
 * @returns maximum quantity number
 */
export function getMaxQuantity(info: ProductAvailabilityInfo): number {
  return info.state === ProductAvailabilityState.AVAILABLE
    ? info.remaining
    : info.inCart;
}

/**
 * Determine if quantity input should be disabled
 * @param state ProductAvailabilityState
 * @returns boolean
 */
export function isQuantityInputDisabled(
  state: ProductAvailabilityState
): boolean {
  return state !== ProductAvailabilityState.AVAILABLE;
}

export interface PaginatedProducts {
  products: Product[];
  nextCursor?: string;
  hasMore: boolean;
}

export interface ProductLoadingOptions {
  limit?: number;
  cursor?: string;
}

export type DisplayPreference = 24 | 48 | 96 | 'all';

/**
 * Navigation-specific interfaces that extend existing Category system
 */
export interface NavigationItem {
  category: Category;
  subcategories: Category[];
  hasProducts?: boolean; // Leverage existing product checking
}

export interface NavigationConfig {
  items: NavigationItem[];
  staticItems: StaticNavigationItem[];
  mobileBreakpoint: number;
  animationDuration: number;
}

export interface StaticNavigationItem {
  id: string;
  name: string;
  slug: string;
  url: string;
  subcategories: StaticNavigationSubItem[];
}

export interface StaticNavigationSubItem {
  id: string;
  name: string;
  slug: string;
  url: string;
}

/**
 * Navigation accessibility interfaces
 */
export interface NavigationAccessibility {
  hasSubmenu: boolean;
  isExpanded: boolean;
  ariaLabel: string;
  keyboardSupport: boolean;
}

/**
 * Navigation error states
 */
export interface NavigationError extends AppError {
  fallbackUsed: boolean;
  staticItemsOnly: boolean;
}

/**
 * Product filtering interfaces
 */
export interface CategoryFilterSubOption {
  id: string;
  name: string;
  slug: string;
  count: number;
}

export interface CategoryFilterOption {
  id: string;
  name: string;
  slug: string;
  count: number;
  subcategories: CategoryFilterSubOption[];
}

export interface ProductFilters {
  brands: string[];
  categories: string[];
  availability?: boolean;
  onSale?: boolean;
}

export interface FilterOptions {
  brands: BrandOption[];
  categories: CategoryFilterOption[];
  /** Whether "On sale only" would leave anything in this listing. */
  hasSale?: boolean;
}

export interface BrandOption {
  name: string;
  count: number;
  slug: string;
}

export interface FilterState {
  activeBrands: Set<string>;
  availabilityOnly?: boolean;
}

/**
 * Filter utility functions
 */
export function createFilterSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .trim();
}
