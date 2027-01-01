/**
 * Most stock here is one of each, so "Last one" on every page says nothing. A
 * count is shown only where some variation of the item has two or more.
 */
export function countWorthShowing(
  variations: { quantity?: number }[]
): boolean {
  return variations.some((v) => (v.quantity ?? 0) > 1);
}
