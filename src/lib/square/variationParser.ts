// /src/lib/square/variationParser.ts
import type {
  ProductVariation,
  VariationConfig,
  VariationSelectionState,
} from './types';

/**
 * Configuration for variation parsing
 * Maps number of parts to attribute names
 */
export const VARIATION_CONFIG: VariationConfig = {
  // Position mappings for different part counts
  attributeMappings: {
    1: ['variant'],
    2: ['size', 'color'],
    3: ['size', 'color', 'material'],
    4: ['size', 'color', 'material', 'style'],
  },

  // Display names for UI
  displayNames: {
    size: 'Size',
    color: 'Color',
    material: 'Material',
    style: 'Style',
    variant: 'Option',
  },
};

/**
 * Detect attribute type based on value heuristics
 * Uses common patterns to guess if a value is a size, color, etc.
 */
function detectAttributeType(value: string): string | null {
  const valueLower = value.toLowerCase().trim();

  // Size patterns: numbers, X/XL patterns, numeric + measurements
  const sizePatterns = [
    /^\d+$/, // Pure numbers: 28, 30, 32
    /^(x*[sl]|m|\d+xl)$/, // XS, S, M, L, XL, XXL, 2XL, 3XL
    /^\d+\.?\d*\s*(in|inch|inches|cm)?$/, // 8.25, 8.25 inches
    /^(small|medium|large|extra)/, // small, medium, large, extra large
  ];

  if (sizePatterns.some((pattern) => pattern.test(valueLower))) {
    return 'size';
  }

  // Color patterns: common color names
  const commonColors = [
    'black',
    'white',
    'red',
    'blue',
    'green',
    'yellow',
    'orange',
    'purple',
    'pink',
    'brown',
    'gray',
    'grey',
    'navy',
    'tan',
    'beige',
    'khaki',
    'denim',
    'indigo',
    'maroon',
    'olive',
    'teal',
    'cream',
    'ivory',
  ];

  if (commonColors.some((color) => valueLower.includes(color))) {
    return 'color';
  }

  // Material patterns
  const commonMaterials = [
    'cotton',
    'polyester',
    'leather',
    'suede',
    'canvas',
    'denim',
    'wool',
    'silk',
    'nylon',
    'fleece',
    'mesh',
  ];

  if (commonMaterials.some((material) => valueLower.includes(material))) {
    return 'material';
  }

  return null;
}

/**
 * Parse a variation name into structured attributes
 * Uses heuristics to detect attribute types when possible, falls back to position-based parsing
 *
 * @param name - The variation name to parse (e.g., "Large, Red" or "Medium, Black, Cotton")
 * @returns Structured attributes object
 */
export function parseVariationName(name: string): Record<string, string> {
  if (!name || name.trim() === '') {
    return {};
  }

  // Split by comma and trim whitespace
  const parts = name
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0);

  if (parts.length === 0) {
    return {};
  }

  // For 2-part variations (most common: size + color), try to detect which is which
  if (parts.length === 2) {
    const type0 = detectAttributeType(parts[0]);
    const type1 = detectAttributeType(parts[1]);

    // If we can detect both types, use them
    if (type0 && type1 && type0 !== type1) {
      return {
        [type0]: parts[0],
        [type1]: parts[1],
      };
    }

    // If we can only detect one, use it and guess the other
    if (type0) {
      const otherType = type0 === 'size' ? 'color' : 'size';
      return {
        [type0]: parts[0],
        [otherType]: parts[1],
      };
    }

    if (type1) {
      const otherType = type1 === 'size' ? 'color' : 'size';
      return {
        [otherType]: parts[0],
        [type1]: parts[1],
      };
    }
  }

  // Single-token names ("Black", "$25") skip comma-based detection above.
  // Still try the same heuristic detector before falling back to the
  // generic 'variant' key, so recognizable values (e.g. plain colors) get
  // their real attribute type and display name instead of "Option".
  if (parts.length === 1) {
    const detectedType = detectAttributeType(parts[0]);
    if (detectedType) {
      return { [detectedType]: parts[0] };
    }
  }

  // Fallback to position-based parsing
  const attributeNames =
    VARIATION_CONFIG.attributeMappings[parts.length] ||
    // Fallback for unknown counts - generate generic names
    Array.from({ length: parts.length }, (_, i) => `attribute_${i + 1}`);

  // Build attributes object
  const attributes: Record<string, string> = {};
  parts.forEach((part, index) => {
    if (index < attributeNames.length) {
      attributes[attributeNames[index]] = part;
    }
  });

  return attributes;
}

/**
 * Build available attributes map from all variations
 * Creates a structure like: { size: ["Small", "Medium", "Large"], color: ["Red", "Blue"] }
 *
 * @param variations - Array of product variations
 * @returns Map of attribute types to their possible values
 */
export function buildAvailableAttributes(
  variations: ProductVariation[]
): Record<string, string[]> {
  const attributeMap: Record<string, Set<string>> = {};

  variations.forEach((variation) => {
    // Only parse if attributes is completely missing (undefined/null)
    // Don't re-parse if it's an empty object {} (intentionally set by createInitialSelectionState)
    if (variation.attributes === undefined || variation.attributes === null) {
      variation.attributes = parseVariationName(variation.name);
    }

    // Add each attribute value to the appropriate set
    Object.entries(variation.attributes).forEach(([attributeType, value]) => {
      if (!attributeMap[attributeType]) {
        attributeMap[attributeType] = new Set();
      }
      attributeMap[attributeType].add(value);
    });
  });

  // Convert sets to arrays — preserve insertion order (variations are pre-sorted by ordinal)
  // Do NOT sort alphabetically: ordinal order from Square is the source of truth,
  // and lexicographic sort breaks numeric variant names like $25/$50/$100/$250.
  const result: Record<string, string[]> = {};
  Object.entries(attributeMap).forEach(([attributeType, valueSet]) => {
    result[attributeType] = Array.from(valueSet);
  });

  return result;
}

/**
 * Find a variation that matches the given attributes
 *
 * @param variations - Array of product variations
 * @param selectedAttributes - Attributes to match against
 * @returns Matching variation or undefined
 */
export function findVariationByAttributes(
  variations: ProductVariation[],
  selectedAttributes: Record<string, string>
): ProductVariation | undefined {
  return variations.find((variation) => {
    if (variation.attributes === undefined || variation.attributes === null) {
      variation.attributes = parseVariationName(variation.name);
    }

    // Check if all selected attributes match this variation
    return Object.entries(selectedAttributes).every(
      ([attributeType, value]) => {
        return variation.attributes?.[attributeType] === value;
      }
    );
  });
}

/**
 * The variation that selecting `value` for `attributeType` should land on.
 *
 * If the exact combination exists it is returned as-is, even when sold out:
 * the shopper picked it deliberately, and the back-in-stock form needs that
 * variation's real ID. If the combination doesn't exist (a sparse matrix,
 * e.g. Black comes in S/M but not L), snap to the closest variation that has
 * the requested value: keep as many of the other current selections as
 * possible, then prefer in stock, then catalog order.
 *
 * Returns undefined only when no variation has `value` for `attributeType`.
 *
 * Shared by the PDP and QuickView controllers so both resolve identically.
 */
export function resolveVariationForSelection(
  variations: ProductVariation[],
  selectedAttributes: Record<string, string>,
  attributeType: string,
  value: string
): ProductVariation | undefined {
  const wanted = { ...selectedAttributes, [attributeType]: value };
  const exact = findVariationByAttributes(variations, wanted);
  if (exact) return exact;

  const matchesInCommon = (v: ProductVariation): number =>
    Object.entries(wanted).filter(([k, val]) => v.attributes?.[k] === val)
      .length;

  return variations
    .filter((v) => v.attributes?.[attributeType] === value)
    .sort(
      (a, b) =>
        matchesInCommon(b) - matchesInCommon(a) ||
        Number(Boolean(b.inStock)) - Number(Boolean(a.inStock))
    )[0];
}

/**
 * Whether a chip for `value` should read as available given the currently
 * selected values of the OTHER attributes: selecting it would land on a
 * variation that is in stock. Unlike a bare "does any variation with this
 * value have stock" check, this respects the current selection, e.g. asking
 * "is size 32 available" while color=Denim is selected is only true if
 * 32/Denim itself is in stock.
 *
 * It resolves the selection exactly as a click does
 * (resolveVariationForSelection), so the server-rendered chips and the
 * client's chip states agree, including on a sparse matrix where the exact
 * combination doesn't exist and a click snaps to the nearest variation.
 *
 * @param variations - Full variation list (each must have `.inStock` populated)
 * @param currentAttributes - The attributes currently selected elsewhere on the page (e.g. color)
 * @param attributeType - The attribute type being evaluated (e.g. 'size')
 * @param value - The candidate value for that attribute type
 */
export function isAttributeValueAvailable(
  variations: ProductVariation[],
  currentAttributes: Record<string, string>,
  attributeType: string,
  value: string
): boolean {
  return Boolean(
    resolveVariationForSelection(
      variations,
      currentAttributes,
      attributeType,
      value
    )?.inStock
  );
}

/**
 * Whether `value` is only made with a different pick of another attribute, so
 * selecting it would change that other choice (Large while Gray is picked, when
 * Large only comes in Black).
 */
export function isAttributeValueElsewhere(
  variations: ProductVariation[],
  currentAttributes: Record<string, string>,
  attributeType: string,
  value: string
): boolean {
  return !findVariationByAttributes(variations, {
    ...currentAttributes,
    [attributeType]: value,
  });
}

/**
 * Get all possible values for a specific attribute type
 *
 * @param variations - Array of product variations
 * @param attributeType - The attribute type to get values for (e.g., 'size', 'color')
 * @returns Array of unique values for that attribute
 */
export function getAttributeValues(
  variations: ProductVariation[],
  attributeType: string
): string[] {
  const values = new Set<string>();

  variations.forEach((variation) => {
    if (variation.attributes === undefined || variation.attributes === null) {
      variation.attributes = parseVariationName(variation.name);
    }

    const value = variation.attributes[attributeType];
    if (value) {
      values.add(value);
    }
  });

  // Preserve insertion order — variations are pre-sorted by ordinal
  return Array.from(values);
}

/**
 * Get the first available variation for a product
 * Useful for setting default selections
 *
 * @param variations - Array of product variations
 * @returns First variation or undefined
 */
export function getDefaultVariation(
  variations: ProductVariation[]
): ProductVariation | undefined {
  return variations.length > 0 ? variations[0] : undefined;
}

/**
 * Get attributes for the default variation
 *
 * @param variations - Array of product variations
 * @returns Attributes of the first variation
 */
export function getDefaultAttributes(
  variations: ProductVariation[]
): Record<string, string> {
  const defaultVariation = getDefaultVariation(variations);
  if (!defaultVariation) {
    return {};
  }

  if (
    defaultVariation.attributes === undefined ||
    defaultVariation.attributes === null
  ) {
    defaultVariation.attributes = parseVariationName(defaultVariation.name);
  }

  return defaultVariation.attributes;
}

/**
 * Check if variations use a specific attribute type
 *
 * @param variations - Array of product variations
 * @param attributeType - The attribute type to check for
 * @returns True if any variation has this attribute type
 */
export function hasAttributeType(
  variations: ProductVariation[],
  attributeType: string
): boolean {
  return variations.some((variation) => {
    if (variation.attributes === undefined || variation.attributes === null) {
      variation.attributes = parseVariationName(variation.name);
    }
    return variation.attributes[attributeType] !== undefined;
  });
}

/**
 * Get display name for an attribute type
 *
 * @param attributeType - The attribute type (e.g., 'size', 'color')
 * @returns Human-readable display name
 */
export function getAttributeDisplayName(attributeType: string): string {
  return (
    VARIATION_CONFIG.displayNames[attributeType] ||
    // Fallback: capitalize first letter
    attributeType.charAt(0).toUpperCase() + attributeType.slice(1)
  );
}

/**
 * Create initial variation selection state
 *
 * @param variations - Array of product variations
 * @returns Initial selection state
 */
export function createInitialSelectionState(
  variations: ProductVariation[]
): VariationSelectionState {
  // For single-variation products, don't parse attributes to avoid showing "Option: Product Name"
  // Skip parsing if:
  // 1. Only one variation AND
  // 2. No commas in name (not using Item Options) AND
  // 3. Name is a default/generic variation name
  const shouldParseAttributes =
    variations.length > 1 ||
    (variations.length === 1 && variations[0].name.includes(','));

  if (shouldParseAttributes) {
    // Ensure all variations have parsed attributes
    variations.forEach((variation) => {
      if (!variation.attributes) {
        variation.attributes = parseVariationName(variation.name);
      }
    });
  } else {
    // Single variation with no commas - FORCE empty attributes (override any existing)
    variations.forEach((variation) => {
      variation.attributes = {}; // Force empty, don't check if it exists
    });
  }

  const availableAttributes = buildAvailableAttributes(variations);
  const defaultAttributes = getDefaultAttributes(variations);
  const currentVariation = findVariationByAttributes(
    variations,
    defaultAttributes
  );

  return {
    selectedAttributes: defaultAttributes,
    availableAttributes,
    currentVariation,
  };
}
