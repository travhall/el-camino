import { describe, it, expect } from 'vitest';
import { explainEmailError, emailTypeLabel } from './failedEmailDisplay';

// Messages as sender.ts produces them: `Resend failed: ${JSON.stringify(error)}`
const resend = (name: string, message: string) =>
  `Resend failed: ${JSON.stringify({ statusCode: 422, name, message })}`;

describe('explainEmailError', () => {
  it.each([
    [
      'an invalid recipient',
      resend(
        'validation_error',
        'Invalid `to` field. The email address needs to be valid.'
      ),
      /email address.*(isn't valid|invalid)/i,
    ],
    [
      'an unverified domain',
      resend(
        'validation_error',
        'The elcaminoskateshop.com domain is not verified.'
      ),
      /domain/i,
    ],
    [
      'a missing API key (Resend constructor)',
      'Missing API key. Pass it to the constructor `new Resend("re_123")`',
      /set up correctly/i,
    ],
    [
      'an invalid API key',
      resend('invalid_api_key', 'API key is invalid'),
      /set up correctly/i,
    ],
    [
      'a rate limit',
      resend('rate_limit_exceeded', 'Too many requests.'),
      /too many|wait/i,
    ],
    [
      'a daily quota',
      resend(
        'daily_quota_exceeded',
        'You have reached your daily email sending quota.'
      ),
      /limit/i,
    ],
  ])('explains %s in plain words', (_label, raw, expected) => {
    expect(explainEmailError(raw)).toMatch(expected);
  });

  it('falls back to a generic sentence for an unknown error', () => {
    const text = explainEmailError('socket hang up');
    expect(text).toMatch(/try again/i);
    expect(text).not.toContain('socket hang up');
  });

  it('never returns the raw string or JSON for a known error', () => {
    const raw = resend('rate_limit_exceeded', 'Too many requests.');
    expect(explainEmailError(raw)).not.toContain('{');
    expect(explainEmailError(raw)).not.toContain('statusCode');
  });

  it('handles an empty error', () => {
    expect(explainEmailError('')).toMatch(/try again/i);
  });
});

describe('emailTypeLabel', () => {
  it('labels both email types', () => {
    expect(emailTypeLabel('order-confirmation')).toBe('Order confirmation');
    expect(emailTypeLabel('shipping-confirmation')).toBe(
      'Shipping confirmation'
    );
  });

  it('treats a record with no type as an order confirmation (old records)', () => {
    expect(emailTypeLabel(undefined)).toBe('Order confirmation');
  });
});
