/**
 * Does a search for an order match the customer's email or phone? Shared by the
 * typed filter (in the browser) and the search across all orders (server).
 */
const PHONE_LIKE = /^[\d\s()+.-]+$/;
const MIN_PHONE_DIGITS = 4;

export function matchesContact(
  query: string,
  email: string,
  phone: string
): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return false;
  if (email.toLowerCase().includes(q)) return true;
  if (!PHONE_LIKE.test(q)) return false;
  const digits = q.replace(/\D/g, '');
  return (
    digits.length >= MIN_PHONE_DIGITS &&
    phone.replace(/\D/g, '').includes(digits)
  );
}
