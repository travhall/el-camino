import { describe, expect, it } from 'vitest';
import { formatCounts, parseCounts } from '../orderCounts';

describe('the remembered order counts', () => {
  it('reads back what it wrote', () => {
    const counts = { count: 9, shipping: 6, pickup: 3 };
    expect(parseCounts(formatCounts(counts))).toEqual(counts);
  });

  it('gives nothing for a missing or odd cookie', () => {
    for (const value of [undefined, '', '9', '9.6', 'a.b.c', '-1.0.0']) {
      expect(parseCounts(value)).toBeNull();
    }
  });
});
