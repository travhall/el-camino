// src/lib/admin/returnPage.ts
//
// Where an admin form post may send the browser back to. The value comes from a
// hidden `from` field, and the redirect target is built by appending a query
// string, so it is checked against the pages that can post here rather than
// with a prefix test: a value carrying its own `?`, `#` or `..` must not get
// through, nor an absolute or protocol-relative URL.

export const ORDER_PAGES = [
  '/admin/orders/shipping',
  '/admin/orders/pickups',
  '/admin/orders/archive',
] as const;

export type OrderPage = (typeof ORDER_PAGES)[number];

/** The page named by a form's `from` field, or `fallback` when it is not one. */
export function returnPage(
  value: FormDataEntryValue | null | undefined,
  fallback: OrderPage = '/admin/orders/shipping'
): OrderPage {
  const from = typeof value === 'string' ? value.trim() : '';
  return (ORDER_PAGES as readonly string[]).includes(from)
    ? (from as OrderPage)
    : fallback;
}

/**
 * Today and Shop carry switches and buttons that post to the settings routes.
 * The page named by `from` when it is one of them, else null.
 */
export function homePage(
  value: FormDataEntryValue | null | undefined
): '/admin' | '/admin/shop' | null {
  return value === '/admin' || value === '/admin/shop' ? value : null;
}
