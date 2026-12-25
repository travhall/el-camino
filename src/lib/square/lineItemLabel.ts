/**
 * Square returns what was bought (size, colour) in a line item's
 * `variationName`, apart from `name`. Lists and order emails need both, or an
 * order cannot be packed from them.
 */

/**
 * The variation worth showing. "Regular" is what Square calls the only
 * variation of an item that has no choices, so it says nothing.
 */
export function variationOf(lineItem: {
  variationName?: string | null;
}): string | undefined {
  const variation = lineItem.variationName?.trim();
  if (!variation || variation.toLowerCase() === 'regular') return undefined;
  return variation;
}

/** "Name — Variation", or just the name. Plain text: escape it for HTML. */
export function itemLabel(name: string, variation?: string): string {
  return variation ? `${name} — ${variation}` : name;
}
