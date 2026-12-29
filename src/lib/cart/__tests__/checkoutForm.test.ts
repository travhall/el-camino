import { describe, it, expect, beforeEach } from 'vitest';
import { checkFields, fieldHint } from '../checkoutForm';

const field = (id: string, type = 'text', value = '') =>
  `<div data-field><input id="${id}" type="${type}" value="${value}"></div>`;

const byId = (id: string) => document.getElementById(id) as HTMLInputElement;

describe('checkFields', () => {
  beforeEach(() => {
    document.body.innerHTML = [
      field('pickup-name'),
      field('pickup-email', 'email'),
      field('pickup-phone', 'tel'),
    ].join('');
  });

  it('returns the required fields that are empty, in order, and marks them', () => {
    byId('pickup-email').value = 'pat@example.com';

    const missing = checkFields('pickup');

    expect(missing.map((f) => f.id)).toEqual(['pickup-name', 'pickup-phone']);
    expect(
      byId('pickup-name').closest('[data-field]')?.hasAttribute('data-missing')
    ).toBe(true);
    expect(
      byId('pickup-email').closest('[data-field]')?.hasAttribute('data-missing')
    ).toBe(false);
  });

  it('counts an address that is not an email as missing', () => {
    byId('pickup-name').value = 'Pat';
    byId('pickup-email').value = 'pat';
    byId('pickup-phone').value = '5551112222';

    expect(checkFields('pickup').map((f) => f.id)).toEqual(['pickup-email']);
  });

  it('takes the mark off once a field is filled', () => {
    checkFields('pickup');
    byId('pickup-name').value = 'Pat';
    checkFields('pickup');

    expect(
      byId('pickup-name').closest('[data-field]')?.hasAttribute('data-missing')
    ).toBe(false);
  });

  it('counts a field that is not on the page', () => {
    document.body.innerHTML = '';
    expect(checkFields('shipping')).toHaveLength(8);
  });
});

describe('fieldHint', () => {
  beforeEach(() => {
    document.body.innerHTML = field('shipping-zip') + field('pickup-email');
  });

  it('asks for an empty field by name', () => {
    expect(fieldHint(byId('shipping-zip'))).toBe('Add your ZIP to continue.');
  });

  it('asks to check a field that is filled in wrongly', () => {
    byId('pickup-email').value = 'pat';
    expect(fieldHint(byId('pickup-email'))).toBe(
      'Check your email to continue.'
    );
  });
});
