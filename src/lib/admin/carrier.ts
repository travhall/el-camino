// src/lib/admin/carrier.ts
//
// Carrier handling shared by the admin order pages (shipping, archive).

/** Carriers offered in the tracking forms, in display order. */
export const CARRIERS = ['USPS', 'UPS', 'FedEx', 'Other'] as const;

/**
 * Guess the carrier from the shape of a tracking number. Returns null when the
 * number matches no known pattern (the operator then picks one by hand).
 */
export function detectCarrier(tracking: string): string | null {
  const t = tracking.replace(/\s+/g, '').toUpperCase();
  if (!t) return null;
  if (/^1Z/i.test(t)) return 'UPS';
  if (/^9[0-9]{19,21}$/.test(t)) return 'USPS';
  if (/^[A-Z]{2}[0-9]{8}[A-Z]{2}$/.test(t)) return 'USPS';
  if (/^96[0-9]{18,20}$/.test(t)) return 'FedEx';
  if (/^[0-9]{12}$/.test(t) && !t.startsWith('9')) return 'FedEx';
  if (/^[0-9]{15}$/.test(t) && !t.startsWith('9')) return 'FedEx';
  return null;
}
