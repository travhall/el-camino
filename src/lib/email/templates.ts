// src/lib/email/templates.ts
//
// Plain HTML email templates with inline styles.
// Inline styles are required for broad email client compatibility.
//
// Email cannot use oklch, so these are the hex values of the stops in global.css:
//   black-pearl-800 → #07191b  (header and footer background)
//   beeswax-900     → #181006  (body text)
//   beeswax-800     → #514539  (muted text)
//   honey-cream-50  → #fffbed  (page background)
//   honey-cream-100 → #fdf1d8  (card background)
//   honey-cream-200 → #f1dfbc  (divider / border)
//   fig-leaf-600    → #404715  (CTA button / accent)
//   fig-leaf-700    → #292f06  (CTA border)
// cSpell:ignore Segoe cellspacing middot

import type { Order } from 'square-legacy';
import type { PendingOrderContact } from './pendingOrders';
import { siteConfig } from '@/lib/site-config';
import { itemLabel, variationOf } from '@/lib/square/lineItemLabel';

interface TemplatePayload {
  order: Order;
  contact: PendingOrderContact;
  hoursLine?: string;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

export function formatMoney(
  amount: bigint | number | undefined | null
): string {
  if (amount == null) return '$0.00';
  const cents = typeof amount === 'bigint' ? Number(amount) : amount;
  return `$${(cents / 100).toFixed(2)}`;
}

export function shortOrderId(orderId: string): string {
  // Show last 8 chars of the Square order ID as a human-friendly reference
  return orderId.slice(-8).toUpperCase();
}

/**
 * Format a pickup ISO timestamp for display in Central Time.
 * Output: "Thu, Apr 10 at 3:00 PM CDT"
 */
export function formatPickupTime(isoString: string): string {
  const date = new Date(isoString);
  return date.toLocaleString('en-US', {
    timeZone: 'America/Chicago',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  });
}

export function escHtml(str: string | null | undefined): string {
  if (!str) return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// ─── Shared layout wrappers ───────────────────────────────────────────────────

function emailWrapper(content: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="X-UA-Compatible" content="IE=edge">
  <title>El Camino Skate Shop</title>
</head>
<body style="margin:0;padding:0;background-color:#fffbed;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#fffbed;">
    <tr>
      <td align="center" style="padding:32px 16px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;">
          ${content}
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function emailHeader(): string {
  return `
  <!-- Header -->
  <tr>
    <td style="background-color:#07191b;border-radius:8px 8px 0 0;padding:28px 32px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
        <tr>
          <td style="vertical-align:middle;">
            <img src="${siteConfig.url}/Icon.png"
                 width="54" height="48"
                 alt="El Camino Skate Shop"
                 style="display:block;border:0;outline:none;text-decoration:none;">
          </td>
          <td style="vertical-align:middle;padding-left:16px;">
            <p style="margin:0;font-size:18px;font-weight:700;letter-spacing:0.06em;color:#fffbed;text-transform:uppercase;line-height:1.1;">
              El Camino
            </p>
            <p style="margin:2px 0 0;font-size:10px;color:#a1aeae;letter-spacing:0.1em;text-transform:uppercase;">
              Skate Shop &middot; Eau Claire, WI
            </p>
          </td>
        </tr>
      </table>
    </td>
  </tr>`;
}

function emailFooter(): string {
  const year = new Date().getFullYear();
  return `
  <!-- Footer -->
  <tr>
    <td style="background-color:#07191b;border-radius:0 0 8px 8px;padding:28px 32px;">
      <!-- Contact row -->
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:16px;">
        <tr>
          <td style="text-align:center;">
            <p style="margin:0 0 6px;font-size:13px;color:#c8d4d3;">
              Questions about your order?
            </p>
            <p style="margin:0;font-size:13px;color:#c8d4d3;">
              <a href="mailto:${siteConfig.contact.email}" style="color:#fffbed;text-decoration:none;font-weight:600;">${siteConfig.contact.email}</a>
              &nbsp;&middot;&nbsp;
              <a href="tel:${siteConfig.contact.phone.number}" style="color:#c8d4d3;text-decoration:none;">${siteConfig.contact.phone.display}</a>
            </p>
            <p style="margin:6px 0 0;font-size:12px;color:#7a8a8a;">
              ${siteConfig.contact.address.display}
            </p>
          </td>
        </tr>
      </table>

      <!-- Divider -->
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:16px;">
        <tr>
          <td style="border-top:1px solid #1c3234;font-size:0;line-height:0;">&nbsp;</td>
        </tr>
      </table>

      <!-- Policy links -->
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:16px;">
        <tr>
          <td style="text-align:center;">
            <a href="${siteConfig.url}/legal/privacy-policy" style="color:#7a8a8a;text-decoration:none;font-size:11px;letter-spacing:0.04em;">Privacy Policy</a>
            <span style="color:#2e4143;font-size:11px;">&nbsp;&nbsp;&middot;&nbsp;&nbsp;</span>
            <a href="${siteConfig.url}/legal/return-policy" style="color:#7a8a8a;text-decoration:none;font-size:11px;letter-spacing:0.04em;">Return Policy</a>
            <span style="color:#2e4143;font-size:11px;">&nbsp;&nbsp;&middot;&nbsp;&nbsp;</span>
            <a href="${siteConfig.url}/legal/shipping-policy" style="color:#7a8a8a;text-decoration:none;font-size:11px;letter-spacing:0.04em;">Shipping Policy</a>
            <span style="color:#2e4143;font-size:11px;">&nbsp;&nbsp;&middot;&nbsp;&nbsp;</span>
            <a href="${siteConfig.url}/legal/terms-and-conditions" style="color:#7a8a8a;text-decoration:none;font-size:11px;letter-spacing:0.04em;">Terms</a>
          </td>
        </tr>
      </table>

      <!-- CAN-SPAM transactional note -->
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
        <tr>
          <td style="text-align:center;">
            <p style="margin:0;font-size:11px;color:#7a8a8a;line-height:1.5;">
              You received this email because you placed an order at El Camino Skate Shop.<br>
              This is a transactional email related to your purchase &mdash; not a marketing message.
            </p>
            <p style="margin:8px 0 0;font-size:11px;color:#7a8a8a;">
              &copy; ${year} El Camino Skate Shop. All rights reserved.
            </p>
          </td>
        </tr>
      </table>
    </td>
  </tr>`;
}

function divider(): string {
  return `<tr><td style="padding:0 32px;"><hr style="border:none;border-top:1px solid #f1dfbc;margin:0;"></td></tr>`;
}

// ─── Line items table ─────────────────────────────────────────────────────────

function lineItemsTable(order: Order): string {
  const items = order.lineItems ?? [];

  const rows = items
    .map((item) => {
      const qty = item.quantity ?? '1';
      const name = escHtml(itemLabel(item.name ?? 'Item', variationOf(item)));
      const total = formatMoney(item.totalMoney?.amount);
      return `
        <tr>
          <td style="padding:10px 0;font-size:14px;color:#181006;vertical-align:top;">
            ${name}
            ${Number(qty) > 1 ? `<span style="color:#514539;font-size:13px;"> &times; ${qty}</span>` : ''}
          </td>
          <td style="padding:10px 0;font-size:14px;color:#181006;text-align:right;vertical-align:top;white-space:nowrap;">
            ${total}
          </td>
        </tr>`;
    })
    .join('');

  const total = formatMoney(order.totalMoney?.amount);

  return `
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
    ${rows}
    <tr>
      <td colspan="2" style="padding:8px 0 0;"><hr style="border:none;border-top:1px solid #f1dfbc;margin:0;"></td>
    </tr>
    <tr>
      <td style="padding:12px 0 0;font-size:15px;font-weight:700;color:#181006;">Total</td>
      <td style="padding:12px 0 0;font-size:15px;font-weight:700;color:#181006;text-align:right;">${total}</td>
    </tr>
  </table>`;
}

// ─── Customer Order Confirmation ──────────────────────────────────────────────

export function buildOrderConfirmationHtml({
  order,
  contact,
  hoursLine = 'See website for hours',
}: TemplatePayload): string {
  const orderId = order.id ?? '';
  const isPickup = contact.fulfillmentMethod === 'pickup';

  const fulfillmentSection = isPickup
    ? pickupDetailsSection(order, hoursLine)
    : shippingDetailsSection(order, contact);

  const content = `
  ${emailHeader()}

  <!-- Body card -->
  <tr>
    <td style="background-color:#ffffff;padding:32px 32px 0;">
      <h1 style="margin:0 0 6px;font-size:22px;font-weight:700;color:#181006;">
        Order Confirmed
      </h1>
      <p style="margin:0 0 20px;font-size:15px;color:#514539;">
        Thanks, ${escHtml(contact.name.split(' ')[0])}! We've got your order.
      </p>
      <p style="margin:0 0 24px;font-size:13px;color:#514539;">
        Order reference: <strong style="color:#181006;">#${shortOrderId(orderId)}</strong>
      </p>
    </td>
  </tr>

  ${divider()}

  <!-- Order items -->
  <tr>
    <td style="background-color:#ffffff;padding:24px 32px;">
      <p style="margin:0 0 16px;font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#514539;">
        Your Order
      </p>
      ${lineItemsTable(order)}
    </td>
  </tr>

  ${divider()}

  <!-- Fulfillment details -->
  ${fulfillmentSection}

  <!-- CTA -->
  <tr>
    <td style="background-color:#ffffff;padding:24px 32px 32px;text-align:center;">
      <a href="${siteConfig.url}/shop/all"
         style="display:inline-block;background-color:#404715;color:#ffffff;font-size:14px;font-weight:600;letter-spacing:0.04em;text-decoration:none;padding:12px 28px;border-radius:6px;border:2px solid #292f06;">
        Continue Shopping
      </a>
    </td>
  </tr>

  ${emailFooter()}`;

  return emailWrapper(content);
}

function shippingDetailsSection(
  order: Order,
  contact: PendingOrderContact
): string {
  const fulfillment = order.fulfillments?.find((f) => f.type === 'SHIPMENT');
  const recipient = fulfillment?.shipmentDetails?.recipient;
  const address = recipient?.address;

  const addressLines = [
    address?.addressLine1 ? escHtml(address.addressLine1) : null,
    address?.addressLine2 ? escHtml(address.addressLine2) : null,
    address
      ? `${escHtml(address.locality)}, ${escHtml(address.administrativeDistrictLevel1)} ${escHtml(address.postalCode)}`
      : null,
  ]
    .filter(Boolean)
    .join('<br>');

  return `
  <tr>
    <td style="background-color:#ffffff;padding:24px 32px;">
      <p style="margin:0 0 16px;font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#514539;">
        Shipping To
      </p>
      <p style="margin:0;font-size:14px;color:#181006;line-height:1.6;">
        <strong>${escHtml(contact.name)}</strong><br>
        ${addressLines || 'Address on file'}
      </p>
      <p style="margin:12px 0 0;font-size:13px;color:#514539;">
        We'll email you when your order ships.
      </p>
    </td>
  </tr>`;
}

function pickupDetailsSection(order: Order, hoursLine: string): string {
  const fulfillment = order.fulfillments?.find((f) => f.type === 'PICKUP');
  const pickupAt = fulfillment?.pickupDetails?.pickupAt;

  let readyText = "We'll reach out when your order is ready.";
  if (pickupAt) {
    readyText = `Ready for pickup by approximately ${formatPickupTime(pickupAt)}.`;
  }

  return `
  <tr>
    <td style="background-color:#ffffff;padding:24px 32px;">
      <p style="margin:0 0 16px;font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#514539;">
        Pick Up Details
      </p>
      <p style="margin:0 0 8px;font-size:14px;color:#181006;line-height:1.6;">
        <strong>${siteConfig.contact.address.display}</strong>
      </p>
      <p style="margin:0 0 8px;font-size:13px;color:#514539;">${readyText}</p>
      <p style="margin:0;font-size:13px;color:#514539;">
        Store hours: ${hoursLine}
      </p>
    </td>
  </tr>`;
}

// ─── Back In Stock Notification ───────────────────────────────────────────────

export interface BackInStockPayload {
  customerName: string;
  productName: string;
  productUrl: string;
  variationName?: string; // e.g. "Size 10" or "Navy / Large"
  price?: number; // cents
}

export function buildBackInStockHtml({
  customerName,
  productName,
  productUrl,
  variationName,
  price,
}: BackInStockPayload): string {
  const firstName = escHtml(customerName.split(' ')[0]);
  const displayName = variationName
    ? `${escHtml(productName)} — ${escHtml(variationName)}`
    : escHtml(productName);
  const priceStr = price != null ? formatMoney(price) : null;

  const content = `
  ${emailHeader()}

  <!-- Body card -->
  <tr>
    <td style="background-color:#ffffff;padding:32px 32px 0;">
      <h1 style="margin:0 0 6px;font-size:22px;font-weight:700;color:#181006;">
        Back in Stock
      </h1>
      <p style="margin:0 0 24px;font-size:15px;color:#514539;">
        Hey ${firstName}, good news — something on your wishlist just came back.
      </p>
    </td>
  </tr>

  ${divider()}

  <!-- Product card -->
  <tr>
    <td style="background-color:#ffffff;padding:24px 32px;">
      <p style="margin:0 0 16px;font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#514539;">
        Now Available
      </p>
      <table role="presentation" cellpadding="0" cellspacing="0"
             style="background-color:#fdf1d8;border-radius:6px;width:100%;">
        <tr>
          <td style="padding:20px 24px;">
            <p style="margin:0 0 4px;font-size:16px;font-weight:700;color:#181006;">
              ${displayName}
            </p>
            ${
              priceStr
                ? `<p style="margin:0 0 16px;font-size:15px;color:#404715;font-weight:600;">${priceStr}</p>`
                : `<p style="margin:0 0 16px;"></p>`
            }
            <a href="${escHtml(productUrl)}"
               style="display:inline-block;background-color:#404715;color:#ffffff;font-size:14px;font-weight:600;letter-spacing:0.04em;text-decoration:none;padding:10px 24px;border-radius:6px;border:2px solid #292f06;">
              Shop Now
            </a>
          </td>
        </tr>
      </table>
      <p style="margin:16px 0 0;font-size:13px;color:#514539;">
        Popular items sell out fast — grab it before it's gone again.
      </p>
    </td>
  </tr>

  ${emailFooter()}`;

  return emailWrapper(content);
}

// ─── Tyler Shipping Order Notification ───────────────────────────────────────

export function buildShippingOrderNotificationHtml({
  order,
  contact,
}: TemplatePayload): string {
  const orderId = order.id ?? '';
  const fulfillment = order.fulfillments?.find((f) => f.type === 'SHIPMENT');
  const recipient = fulfillment?.shipmentDetails?.recipient;
  const address = recipient?.address;
  const total = formatMoney(order.totalMoney?.amount);

  const addressLines = [
    address?.addressLine1 ? escHtml(address.addressLine1) : null,
    address?.addressLine2 ? escHtml(address.addressLine2) : null,
    address
      ? `${escHtml(address.locality)}, ${escHtml(address.administrativeDistrictLevel1)} ${escHtml(address.postalCode)}`
      : null,
  ]
    .filter(Boolean)
    .join('<br>');

  const content = `
  ${emailHeader()}

  <!-- Body card -->
  <tr>
    <td style="background-color:#ffffff;padding:32px 32px 0;">
      <h1 style="margin:0 0 6px;font-size:20px;font-weight:700;color:#181006;">
        New Shipping Order
      </h1>
      <p style="margin:0 0 20px;font-size:15px;color:#514539;">
        A customer placed an order for shipping. Pack it up and drop it off.
      </p>
    </td>
  </tr>

  ${divider()}

  <!-- Customer info -->
  <tr>
    <td style="background-color:#ffffff;padding:24px 32px;">
      <p style="margin:0 0 12px;font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#514539;">
        Customer
      </p>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
        <tr>
          <td style="font-size:14px;color:#514539;padding-bottom:4px;width:100px;">Name</td>
          <td style="font-size:14px;color:#181006;font-weight:600;padding-bottom:4px;">${escHtml(contact.name)}</td>
        </tr>
        <tr>
          <td style="font-size:14px;color:#514539;padding-bottom:4px;">Email</td>
          <td style="font-size:14px;color:#181006;padding-bottom:4px;">
            <a href="mailto:${escHtml(contact.email)}" style="color:#404715;text-decoration:none;">${escHtml(contact.email)}</a>
          </td>
        </tr>
        <tr>
          <td style="font-size:14px;color:#514539;">Order Ref</td>
          <td style="font-size:14px;color:#181006;font-family:monospace;">#${shortOrderId(orderId)}</td>
        </tr>
      </table>
    </td>
  </tr>

  ${divider()}

  <!-- Ship to address -->
  <tr>
    <td style="background-color:#ffffff;padding:24px 32px;">
      <p style="margin:0 0 12px;font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#514539;">
        Ship To
      </p>
      <p style="margin:0;font-size:14px;color:#181006;line-height:1.7;">
        <strong>${escHtml(contact.name)}</strong><br>
        ${addressLines || 'Address not captured'}
      </p>
    </td>
  </tr>

  ${divider()}

  <!-- Order items -->
  <tr>
    <td style="background-color:#ffffff;padding:24px 32px 24px;">
      <p style="margin:0 0 16px;font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#514539;">
        Items &mdash; ${total}
      </p>
      ${lineItemsTable(order)}
    </td>
  </tr>

  ${divider()}

  <!-- Mark shipped CTA -->
  <tr>
    <td style="background-color:#ffffff;padding:24px 32px 32px;text-align:center;">
      <a href="${siteConfig.url}/admin/orders/shipping"
         style="display:inline-block;background-color:#404715;color:#ffffff;font-size:14px;font-weight:600;letter-spacing:0.04em;text-decoration:none;padding:12px 28px;border-radius:6px;border:2px solid #292f06;">
        Mark as Shipped
      </a>
      <p style="margin:12px 0 0;font-size:12px;color:#514539;">
        Once shipped, enter the tracking number in the admin panel to notify the customer.
      </p>
    </td>
  </tr>

  ${emailFooter()}`;

  return emailWrapper(content);
}

// ─── Customer Shipping Confirmation ───────────────────────────────────────────

export interface ShippingConfirmationPayload {
  order: import('square-legacy').Order;
  contact: PendingOrderContact;
  trackingNumber?: string;
  carrier?: string; // "USPS" | "UPS" | "FedEx" | "Other"
}

function trackingUrl(carrier: string, tracking: string): string | null {
  switch (carrier.toUpperCase()) {
    case 'USPS':
      return `https://tools.usps.com/go/TrackConfirmAction?tLabels=${tracking}`;
    case 'UPS':
      return `https://www.ups.com/track?tracknum=${tracking}`;
    case 'FEDEX':
      return `https://www.fedex.com/fedextrack/?trknbr=${tracking}`;
    default:
      return null;
  }
}

export function buildShippingConfirmationHtml({
  order,
  contact,
  trackingNumber,
  carrier,
}: ShippingConfirmationPayload): string {
  const orderId = order.id ?? '';
  const firstName = escHtml(contact.name.split(' ')[0]);
  const hasTracking = !!trackingNumber;
  const trackLink =
    hasTracking && carrier ? trackingUrl(carrier, trackingNumber!) : null;

  const trackingSection = hasTracking
    ? `
  ${divider()}
  <tr>
    <td style="background-color:#ffffff;padding:24px 32px;">
      <p style="margin:0 0 12px;font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#514539;">
        Tracking
      </p>
      <div style="background-color:#fdf1d8;border-radius:6px;padding:16px 20px;">
        ${carrier ? `<p style="margin:0 0 4px;font-size:13px;color:#514539;">${carrier}</p>` : ''}
        <p style="margin:0 0 ${trackLink ? '16px' : '0'};font-size:15px;font-weight:700;color:#181006;font-family:monospace;letter-spacing:0.04em;">
          ${trackingNumber}
        </p>
        ${
          trackLink
            ? `<a href="${trackLink}"
               style="display:inline-block;background-color:#404715;color:#ffffff;font-size:13px;font-weight:600;text-decoration:none;padding:8px 20px;border-radius:6px;border:2px solid #292f06;">
               Track Package
             </a>`
            : ''
        }
      </div>
    </td>
  </tr>`
    : '';

  const content = `
  ${emailHeader()}

  <!-- Body card -->
  <tr>
    <td style="background-color:#ffffff;padding:32px 32px 0;">
      <h1 style="margin:0 0 6px;font-size:22px;font-weight:700;color:#181006;">
        Your order is on its way
      </h1>
      <p style="margin:0 0 20px;font-size:15px;color:#514539;">
        Hey ${firstName}, your El Camino order has shipped!
      </p>
      <p style="margin:0 0 24px;font-size:13px;color:#514539;">
        Order reference: <strong style="color:#181006;">#${shortOrderId(orderId)}</strong>
      </p>
    </td>
  </tr>

  ${divider()}

  <!-- Order items -->
  <tr>
    <td style="background-color:#ffffff;padding:24px 32px;">
      <p style="margin:0 0 16px;font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#514539;">
        What's in the box
      </p>
      ${lineItemsTable(order)}
    </td>
  </tr>

  ${trackingSection}

  <!-- CTA -->
  <tr>
    <td style="background-color:#ffffff;padding:24px 32px 32px;text-align:center;">
      <a href="${siteConfig.url}/shop/all"
         style="display:inline-block;background-color:#404715;color:#ffffff;font-size:14px;font-weight:600;letter-spacing:0.04em;text-decoration:none;padding:12px 28px;border-radius:6px;border:2px solid #292f06;">
        Shop Again
      </a>
      <p style="margin:12px 0 0;font-size:12px;color:#514539;">
        Questions? Reply to this email or give us a call.
      </p>
    </td>
  </tr>

  ${emailFooter()}`;

  return emailWrapper(content);
}

// ─── Tyler Pick Up Notification ────────────────────────────────────────────────

export function buildPickupNotificationHtml({
  order,
  contact,
}: TemplatePayload): string {
  const orderId = order.id ?? '';
  const fulfillment = order.fulfillments?.find((f) => f.type === 'PICKUP');
  const notes = fulfillment?.pickupDetails?.note ?? '';
  const total = formatMoney(order.totalMoney?.amount);

  // Extract customer notes from the pickup note field (appended by create-checkout)
  const customerNotesMatch = notes.match(/Customer Notes:\s*(.+)$/s);
  const customerNotes = customerNotesMatch?.[1]?.trim() ?? null;

  const content = `
  ${emailHeader()}

  <!-- Body card -->
  <tr>
    <td style="background-color:#ffffff;padding:32px 32px 0;">
      <h1 style="margin:0 0 6px;font-size:20px;font-weight:700;color:#181006;">
        New Pick Up Order
      </h1>
      <p style="margin:0 0 20px;font-size:15px;color:#514539;">
        A customer is coming to pick up their order.
      </p>
    </td>
  </tr>

  ${divider()}

  <!-- Customer info -->
  <tr>
    <td style="background-color:#ffffff;padding:24px 32px;">
      <p style="margin:0 0 12px;font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#514539;">
        Customer
      </p>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
        <tr>
          <td style="font-size:14px;color:#514539;padding-bottom:4px;width:100px;">Name</td>
          <td style="font-size:14px;color:#181006;font-weight:600;padding-bottom:4px;">${escHtml(contact.name)}</td>
        </tr>
        <tr>
          <td style="font-size:14px;color:#514539;padding-bottom:4px;">Email</td>
          <td style="font-size:14px;color:#181006;padding-bottom:4px;">
            <a href="mailto:${escHtml(contact.email)}" style="color:#404715;text-decoration:none;">${escHtml(contact.email)}</a>
          </td>
        </tr>
        <tr>
          <td style="font-size:14px;color:#514539;">Order Ref</td>
          <td style="font-size:14px;color:#181006;font-family:monospace;">#${shortOrderId(orderId)}</td>
        </tr>
      </table>
      ${
        customerNotes
          ? `<div style="margin-top:12px;padding:10px 14px;background-color:#fdf1d8;border-left:3px solid #404715;border-radius:0 4px 4px 0;">
             <p style="margin:0;font-size:13px;color:#181006;"><strong>Customer note:</strong> ${escHtml(customerNotes)}</p>
           </div>`
          : ''
      }
    </td>
  </tr>

  ${divider()}

  <!-- Order items -->
  <tr>
    <td style="background-color:#ffffff;padding:24px 32px 24px;">
      <p style="margin:0 0 16px;font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#514539;">
        Items &mdash; ${total}
      </p>
      ${lineItemsTable(order)}
    </td>
  </tr>

  ${divider()}

  <!-- Mark picked up CTA -->
  <tr>
    <td style="background-color:#ffffff;padding:24px 32px 32px;text-align:center;">
      <a href="${siteConfig.url}/admin/orders/pickups"
         style="display:inline-block;background-color:#404715;color:#ffffff;font-size:14px;font-weight:600;letter-spacing:0.04em;text-decoration:none;padding:12px 28px;border-radius:6px;border:2px solid #292f06;">
        Mark as Picked Up
      </a>
      <p style="margin:12px 0 0;font-size:12px;color:#514539;">
        Once they've collected their order, mark it complete in the admin panel.
      </p>
    </td>
  </tr>

  ${emailFooter()}`;

  return emailWrapper(content);
}

// ─── Customer Pick Up Ready ─────────────────────────────────────────────────────

export interface PickupReminderPayload {
  customerName: string;
  orderId: string; // raw Square ID — short form derived internally
  items: { name: string; variation?: string; qty: string }[];
  hoursLine?: string; // formatted hours string, e.g. "Wed–Fri 11am–7pm · Sat 11am–7pm"
  variant?: 'ready' | 'reminder'; // the news, or a nudge after it
}

export function buildPickupReminderHtml({
  customerName,
  orderId,
  items,
  hoursLine = 'See website for hours',
  variant = 'ready',
}: PickupReminderPayload): string {
  const firstName = escHtml(customerName.split(' ')[0]);
  const reminder = variant === 'reminder';
  const heading = reminder
    ? 'Your order is waiting for you'
    : 'Your order is ready';
  const lead = reminder
    ? 'just a reminder — your pickup order is still here and ready to collect.'
    : 'your pickup order is ready to collect.';
  const shortId = orderId.slice(-8).toUpperCase();

  const itemRows = items
    .map(
      (item) => `
      <tr>
        <td style="padding:8px 0;font-size:14px;color:#181006;vertical-align:top;">
          ${escHtml(itemLabel(item.name, item.variation))}
          ${Number(item.qty) > 1 ? `<span style="color:#514539;font-size:13px;"> &times; ${item.qty}</span>` : ''}
        </td>
      </tr>`
    )
    .join('');

  const content = `
  ${emailHeader()}

  <!-- Body card -->
  <tr>
    <td style="background-color:#ffffff;padding:32px 32px 0;">
      <h1 style="margin:0 0 6px;font-size:22px;font-weight:700;color:#181006;">
        ${heading}
      </h1>
      <p style="margin:0 0 20px;font-size:15px;color:#514539;">
        Hey ${firstName}, ${lead}
      </p>
      <p style="margin:0 0 24px;font-size:13px;color:#514539;">
        Order reference: <strong style="color:#181006;">#${shortId}</strong>
      </p>
    </td>
  </tr>

  ${divider()}

  <!-- Order items -->
  <tr>
    <td style="background-color:#ffffff;padding:24px 32px;">
      <p style="margin:0 0 16px;font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#514539;">
        Your Order
      </p>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
        ${itemRows}
      </table>
    </td>
  </tr>

  ${divider()}

  <!-- Pick Up details -->
  <tr>
    <td style="background-color:#ffffff;padding:24px 32px;">
      <p style="margin:0 0 16px;font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#514539;">
        Pick Up Details
      </p>
      <p style="margin:0 0 8px;font-size:14px;color:#181006;line-height:1.6;">
        <strong>${siteConfig.contact.address.display}</strong>
      </p>
      <p style="margin:0 0 8px;font-size:13px;color:#514539;">Stop by when you can — we'll hold it for you.</p>
      <p style="margin:0;font-size:13px;color:#514539;">
        Store hours: ${hoursLine}
      </p>
    </td>
  </tr>

  <!-- CTA -->
  <tr>
    <td style="background-color:#ffffff;padding:24px 32px 32px;text-align:center;">
      <p style="margin:0 0 16px;font-size:14px;color:#514539;">
        Questions or need to make other arrangements? Give us a call.
      </p>
      <a href="tel:${siteConfig.contact.phone.number}"
         style="display:inline-block;background-color:#404715;color:#ffffff;font-size:14px;font-weight:600;letter-spacing:0.04em;text-decoration:none;padding:12px 28px;border-radius:6px;border:2px solid #292f06;">
        ${siteConfig.contact.phone.display}
      </a>
    </td>
  </tr>

  ${emailFooter()}`;

  return emailWrapper(content);
}

// ─── Tyler Back-in-Stock Subscriber Notification ─────────────────────────────

export function buildBisAdminNotificationHtml({
  subscriberEmail,
  productName,
  totalSubscribers,
  adminUrl,
}: {
  subscriberEmail: string;
  productName: string;
  totalSubscribers: number;
  adminUrl: string;
}): string {
  const content = `
  ${emailHeader()}

  <tr>
    <td style="background-color:#ffffff;padding:32px 32px 0;">
      <h1 style="margin:0 0 6px;font-size:22px;font-weight:700;color:#181006;">
        New Back-in-Stock Request
      </h1>
      <p style="margin:0 0 24px;font-size:15px;color:#514539;">
        Someone wants to know when <strong>${escHtml(productName)}</strong> is available again.
      </p>
    </td>
  </tr>

  ${divider()}

  <tr>
    <td style="background-color:#ffffff;padding:24px 32px;">
      <table role="presentation" cellpadding="0" cellspacing="0"
             style="background-color:#fdf1d8;border-radius:6px;width:100%;">
        <tr>
          <td style="padding:20px 24px;">
            <p style="margin:0 0 4px;font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#514539;">
              Subscriber
            </p>
            <p style="margin:0 0 16px;font-size:16px;font-weight:600;color:#181006;">
              ${escHtml(subscriberEmail)}
            </p>
            <p style="margin:0 0 4px;font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#514539;">
              Total waiting
            </p>
            <p style="margin:0 0 16px;font-size:16px;font-weight:600;color:#181006;">
              ${totalSubscribers} ${totalSubscribers === 1 ? 'person' : 'people'}
            </p>
            <a href="${escHtml(adminUrl)}"
               style="display:inline-block;background-color:#404715;color:#ffffff;font-size:14px;font-weight:600;letter-spacing:0.04em;text-decoration:none;padding:10px 24px;border-radius:6px;border:2px solid #292f06;">
              View in Admin
            </a>
          </td>
        </tr>
      </table>
    </td>
  </tr>

  ${emailFooter()}`;

  return emailWrapper(content);
}
