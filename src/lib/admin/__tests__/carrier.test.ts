import { describe, it, expect } from 'vitest';
import { CARRIERS, detectCarrier } from '../carrier';

describe('detectCarrier', () => {
  it.each([
    ['1Z999AA10123456784', 'UPS'],
    ['1z999aa10123456784', 'UPS'],
    ['9400111899223344556677', 'USPS'],
    ['9400 1118 9922 3344 5566 77', 'USPS'],
    ['EA12345678US', 'USPS'],
    ['123456789012', 'FedEx'],
    ['123456789012345', 'FedEx'],
  ])('%s is %s', (tracking, carrier) => {
    expect(detectCarrier(tracking)).toBe(carrier);
  });

  it.each([[''], ['   '], ['ABC'], ['12345'], ['912345678901']])(
    'returns null for %j',
    (tracking) => {
      expect(detectCarrier(tracking)).toBeNull();
    }
  );
});

// Known gaps in the detection moved here unchanged from shipping.astro (plan
// 240). `it.fails` passes while the gap exists and breaks when someone fixes
// it, at which point turn these into ordinary cases above.
describe('detectCarrier known gaps', () => {
  it.fails(
    'real USPS international numbers (2 letters, 9 digits, 2 letters) are detected',
    () => {
      expect(detectCarrier('EA123456789US')).toBe('USPS');
    }
  );

  it.fails(
    'a 22-digit FedEx Ground 96 number is FedEx, not swallowed by the USPS pattern',
    () => {
      expect(detectCarrier('9612345678901234567890')).toBe('FedEx');
    }
  );
});

describe('CARRIERS', () => {
  it('lists every carrier detectCarrier can return', () => {
    for (const t of ['1Z999', '9400111899223344556677', '123456789012']) {
      expect(CARRIERS).toContain(detectCarrier(t));
    }
  });
});
