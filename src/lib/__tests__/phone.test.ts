import { describe, it, expect } from 'vitest';
import { toTelNumber } from '../phone';

describe('toTelNumber', () => {
  it('adds the US country code to a 10-digit number', () => {
    expect(toTelNumber('(715) 912-1169')).toBe('+17159121169');
    expect(toTelNumber('715.912.1169')).toBe('+17159121169');
  });

  it('keeps a number that already has its country code', () => {
    expect(toTelNumber('1 (715) 912-1169')).toBe('+17159121169');
    expect(toTelNumber('+1 715 912 1169')).toBe('+17159121169');
    expect(toTelNumber('+44 20 7946 0958')).toBe('+442079460958');
  });

  it('returns an empty string when there are no digits', () => {
    expect(toTelNumber('')).toBe('');
    expect(toTelNumber('call us')).toBe('');
  });
});
