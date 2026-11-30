// src/lib/email/failedEmailDisplay.ts
//
// Plain-words presentation of a failed-email record for the admin. The stored
// `error` is whatever sender.ts threw: usually
// `Resend failed: {"statusCode":422,"name":"validation_error","message":"..."}`,
// or the Resend constructor's own "Missing API key" message.

import type { FailedEmailRecord } from './failedEmails';

const GENERIC =
  "The email service reported a problem. Try again; if it keeps failing, contact the customer another way and use 'Mark as handled'.";

/**
 * One sentence Tyler can act on. Known Resend errors get specific advice;
 * everything else gets a generic line. The raw string is never returned here,
 * the page shows it separately under "Details".
 */
export function explainEmailError(raw: string): string {
  const lower = (raw ?? '').toLowerCase();

  if (
    /missing api key|invalid_api_key|restricted_api_key|api key is invalid/.test(
      lower
    )
  ) {
    return "Email sending isn't set up correctly: the email service rejected the shop's API key. This needs fixing before any email can go out.";
  }
  if (/domain.*not verified|not verified.*domain/.test(lower)) {
    return "The shop's sending domain isn't verified with the email service. This needs fixing before any email can go out.";
  }
  if (
    /invalid[^a-z]+`?to`?|invalid_to|invalid.*recipient|invalid.*email/.test(
      lower
    )
  ) {
    return "The customer's email address isn't valid, so the email service refused it. Contact the customer another way, then use 'Mark as handled'.";
  }
  if (/quota/.test(lower)) {
    return "The email plan's sending limit has been reached. Emails will send again when the limit resets, or when the plan is upgraded.";
  }
  if (/rate_limit|too many requests|rate limit/.test(lower)) {
    return 'Too many emails were sent at once. Wait a minute, then try again.';
  }
  return GENERIC;
}

export function emailTypeLabel(type: FailedEmailRecord['emailType']): string {
  return type === 'shipping-confirmation'
    ? 'Shipping confirmation'
    : 'Order confirmation';
}
