import { describe, it, expect } from 'vitest';
import { matchesContact } from '../contactSearch';

const EMAIL = 'Cory@Example.com';
const PHONE = '+16145551234';

describe('matchesContact', () => {
  it('matches part of an email, whatever the case', () => {
    expect(matchesContact('cory@exa', EMAIL, PHONE)).toBe(true);
  });

  it('matches a phone number however it is punctuated', () => {
    expect(matchesContact('(614) 555-1234', EMAIL, PHONE)).toBe(true);
    expect(matchesContact('555 1234', EMAIL, PHONE)).toBe(true);
  });

  it('ignores a few digits and words with digits in them', () => {
    expect(matchesContact('123', '', PHONE)).toBe(false);
    expect(matchesContact('size 1234', '', PHONE)).toBe(false);
  });

  it('matches nothing for an empty search', () => {
    expect(matchesContact(' ', EMAIL, PHONE)).toBe(false);
  });
});
