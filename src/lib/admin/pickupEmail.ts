// src/lib/admin/pickupEmail.ts
//
// What the pick up email button on an order row says: "ready" until the customer
// has been told, "reminder" after. The server draws the row with it and
// src/scripts/adminOrderList.ts redraws the row with it after a send, so it
// imports nothing and runs in both places.

export type PickupEmailKind = 'ready' | 'reminder';

export interface PickupButton {
  kind: PickupEmailKind;
  label: string;
  ariaLabel: string;
  /** The question asked before sending. */
  confirm: string;
  /** When the emails went, shown under the button; empty before the first. */
  line: string;
}

/** `readyOn` and `remindedOn` are already in words, e.g. "Sat, Dec 26, 3:05 PM CST". */
export function pickupButton({
  name,
  short,
  readyOn,
  remindedOn,
}: {
  name: string;
  short: string;
  readyOn?: string;
  remindedOn?: string;
}): PickupButton {
  if (!readyOn) {
    return {
      kind: 'ready',
      label: 'Send ready email',
      ariaLabel: `Email ${name} that their order is ready`,
      confirm: `Email ${name} that order #${short} is ready for pickup?`,
      line: '',
    };
  }
  const last = remindedOn ? ` The last reminder went on ${remindedOn}.` : '';
  return {
    kind: 'reminder',
    label: 'Send reminder',
    ariaLabel: `Email ${name} a reminder about their order`,
    confirm: `Email ${name} a reminder that order #${short} is waiting for pickup? The ready email went on ${readyOn}.${last}`,
    line: [`Sent ${readyOn}`, remindedOn && `Reminded ${remindedOn}`]
      .filter(Boolean)
      .join(' · '),
  };
}
