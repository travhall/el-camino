import { describe, it, expect } from 'vitest';
import { returnPage } from '../returnPage';

describe('returnPage', () => {
  it.each([
    '/admin/orders/shipping',
    '/admin/orders/pickups',
    '/admin/orders/archive',
  ])('accepts %s', (page) => {
    expect(returnPage(page)).toBe(page);
  });

  it('trims whitespace', () => {
    expect(returnPage('  /admin/orders/archive ')).toBe(
      '/admin/orders/archive'
    );
  });

  it.each([
    ['an external URL', 'https://evil.example/admin/orders/'],
    ['a protocol-relative URL', '//evil.example/admin/orders/'],
    ['another admin area', '/admin/settings/hours'],
    ['a query string smuggled on', '/admin/orders/archive?x=1'],
    ['a fragment smuggled on', '/admin/orders/archive#x'],
    ['a prefix match only', '/admin/orders/archive/../../x'],
    ['an empty string', ''],
  ])('falls back for %s', (_label, value) => {
    expect(returnPage(value)).toBe('/admin/orders/shipping');
  });

  it('falls back for a missing or non-string value', () => {
    expect(returnPage(null)).toBe('/admin/orders/shipping');
    expect(returnPage(undefined)).toBe('/admin/orders/shipping');
    expect(returnPage(new File([''], 'x'))).toBe('/admin/orders/shipping');
  });

  it('uses the fallback it is given', () => {
    expect(returnPage('nope', '/admin/orders/pickups')).toBe(
      '/admin/orders/pickups'
    );
  });
});
