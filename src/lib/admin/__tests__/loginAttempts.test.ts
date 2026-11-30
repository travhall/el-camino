// @vitest-environment node
import { describe, it, expect, beforeEach, vi } from 'vitest';

const { records, store, failing } = vi.hoisted(() => {
  const records = new Map<string, unknown>();
  const failing = { value: false };
  const store = {
    get: vi.fn(async (key: string) => {
      if (failing.value) throw new Error('blobs down');
      return records.get(key) ?? null;
    }),
    setJSON: vi.fn(async (key: string, value: unknown) => {
      if (failing.value) throw new Error('blobs down');
      records.set(key, value);
    }),
    delete: vi.fn(async (key: string) => {
      if (failing.value) throw new Error('blobs down');
      records.delete(key);
    }),
  };
  return { records, store, failing };
});

vi.mock('@netlify/blobs', () => ({ getStore: vi.fn(() => store) }));

import {
  LOGIN_MAX_FAILURES,
  LOGIN_WINDOW_MS,
  clearLoginFailures,
  loginBlockedFor,
  recordLoginFailure,
  resetLoginAttemptsMemory,
} from '../loginAttempts';

const NOW = 1_800_000_000_000;

async function fail(client: string, times: number, at = NOW) {
  for (let i = 0; i < times; i++) await recordLoginFailure(client, at);
}

describe('loginAttempts (plan 255)', () => {
  beforeEach(() => {
    records.clear();
    failing.value = false;
    resetLoginAttemptsMemory();
    vi.clearAllMocks();
  });

  it('lets a client with no failures in', async () => {
    expect(await loginBlockedFor('1.2.3.4', NOW)).toBe(0);
  });

  it('blocks after the eighth failure, not before', async () => {
    await fail('1.2.3.4', LOGIN_MAX_FAILURES - 1);
    expect(await loginBlockedFor('1.2.3.4', NOW)).toBe(0);
    await fail('1.2.3.4', 1);
    expect(await loginBlockedFor('1.2.3.4', NOW)).toBeGreaterThan(0);
  });

  it('says how many seconds are left, counted from the first failure', async () => {
    await fail('1.2.3.4', LOGIN_MAX_FAILURES, NOW);
    expect(await loginBlockedFor('1.2.3.4', NOW)).toBe(LOGIN_WINDOW_MS / 1000);
    expect(await loginBlockedFor('1.2.3.4', NOW + 5 * 60_000)).toBe(10 * 60);
  });

  it('lets the client back in once the window has passed', async () => {
    await fail('1.2.3.4', LOGIN_MAX_FAILURES, NOW);
    expect(await loginBlockedFor('1.2.3.4', NOW + LOGIN_WINDOW_MS + 1)).toBe(0);
  });

  it('starts a new window instead of adding to an old one', async () => {
    await fail('1.2.3.4', LOGIN_MAX_FAILURES - 1, NOW);
    await recordLoginFailure('1.2.3.4', NOW + LOGIN_WINDOW_MS + 1);
    expect(await loginBlockedFor('1.2.3.4', NOW + LOGIN_WINDOW_MS + 2)).toBe(0);
  });

  it('keeps clients apart', async () => {
    await fail('1.2.3.4', LOGIN_MAX_FAILURES);
    expect(await loginBlockedFor('5.6.7.8', NOW)).toBe(0);
  });

  it('a correct login clears the count', async () => {
    await fail('1.2.3.4', LOGIN_MAX_FAILURES);
    await clearLoginFailures('1.2.3.4');
    expect(await loginBlockedFor('1.2.3.4', NOW)).toBe(0);
  });

  it('counts across instances: a fresh instance still sees the failures', async () => {
    await fail('1.2.3.4', LOGIN_MAX_FAILURES);
    resetLoginAttemptsMemory(); // another instance has an empty memory
    expect(await loginBlockedFor('1.2.3.4', NOW)).toBeGreaterThan(0);
  });

  it('stores no raw IP address', async () => {
    await fail('203.0.113.7', 1);
    const keys = [...records.keys()];
    expect(keys).toHaveLength(1);
    expect(keys[0]).toMatch(/^[0-9a-f]{32}$/);
    expect(JSON.stringify([...records])).not.toContain('203.0.113.7');
  });

  it('falls back to this instance when Blobs is down, and does not throw', async () => {
    failing.value = true;
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await fail('1.2.3.4', LOGIN_MAX_FAILURES);
    expect(await loginBlockedFor('1.2.3.4', NOW)).toBeGreaterThan(0);
    await expect(clearLoginFailures('1.2.3.4')).resolves.toBeUndefined();
    expect(await loginBlockedFor('1.2.3.4', NOW)).toBe(0);
  });

  it('ignores a record it cannot read as a count', async () => {
    await fail('1.2.3.4', 1);
    const [key] = [...records.keys()];
    records.set(key, { nonsense: true });
    expect(await loginBlockedFor('1.2.3.4', NOW)).toBe(0);
  });
});
