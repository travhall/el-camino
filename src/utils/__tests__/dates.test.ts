import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatDate } from '../dates';

describe('formatDate', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("gives the day it was in the shop, not on the server's clock", () => {
    // Netlify runs on UTC, where an evening in Nixa is already tomorrow.
    vi.stubEnv('TZ', 'UTC');

    expect(formatDate('2026-12-23T04:42:36.718Z')).toBe('December 22, 2026');
    expect(formatDate('2026-03-30T20:43:18-05:00')).toBe('March 30, 2026');
  });
});
