// src/lib/phone.ts
// Build the dialable `tel:` / schema.org form of a phone number.

/**
 * "(715) 912-1169" -> "+17159121169".
 *
 * A bare 10-digit number is a US/Canada number, so it gets the `1` country
 * code. Without it `+7159121169` reads as country code 7 (Russia/Kazakhstan)
 * and a phone following the link dials the wrong country. Anything longer is
 * taken to already include its country code. No digits gives an empty string.
 */
export function toTelNumber(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (!digits) return '';
  return digits.length === 10 ? `+1${digits}` : `+${digits}`;
}
