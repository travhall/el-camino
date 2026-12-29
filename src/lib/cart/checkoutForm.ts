// What the cart page needs from the shopper before it can take payment.

export type FulfillmentMethod = 'shipping' | 'pickup';

type Field = HTMLInputElement | HTMLSelectElement;

/** Field id and the words for it in "Add your … to continue." */
const REQUIRED: Record<FulfillmentMethod, Record<string, string>> = {
  shipping: {
    'shipping-first-name': 'first name',
    'shipping-last-name': 'last name',
    'shipping-email': 'email',
    'shipping-phone': 'phone',
    'shipping-address': 'street address',
    'shipping-city': 'city',
    'shipping-state': 'state',
    'shipping-zip': 'ZIP',
  },
  pickup: {
    'pickup-name': 'full name',
    'pickup-email': 'email',
    'pickup-phone': 'phone',
  },
};

const LABELS: Record<string, string> = {
  ...REQUIRED.shipping,
  ...REQUIRED.pickup,
};

/**
 * The required fields that still need something, top to bottom, each marked on
 * its `[data-field]` wrapper. A field missing from the page counts too, so
 * checkout never goes ahead without it.
 */
export function checkFields(method: FulfillmentMethod): Field[] {
  return Object.keys(REQUIRED[method]).flatMap((id) => {
    const field = document.getElementById(id) as Field | null;
    const bad = !field || !field.value.trim() || !field.validity.valid;
    field?.closest('[data-field]')?.toggleAttribute('data-missing', bad);
    return bad ? [field ?? ({ id, value: '' } as Field)] : [];
  });
}

export function fieldHint(field: Field): string {
  const verb = field.value.trim() ? 'Check' : 'Add';
  return `${verb} your ${LABELS[field.id]} to continue.`;
}
