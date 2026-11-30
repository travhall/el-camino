// src/lib/admin/loginAttempts.ts (plan 255)
//
// Failed admin logins per client, shared by every function instance.
//
// The login route used to keep its count in one instance's memory. Measured on
// staging (plan 250): 50 wrong passwords in a row were stopped after 8, but a
// burst of 60 at once got 35 through, because the burst landed on about five
// warm instances that each started at zero. The limit was really 8 times the
// number of instances.
//
// The count now lives in Netlify Blobs (`admin-login-attempts`), one record per
// client, so every instance sees the same number. Only FAILED attempts count, and
// a correct password clears the record, so Tyler signing in and out all week never
// builds toward a block.
//
// Two honest limits:
//  - get-then-set is not atomic, so a burst of truly simultaneous requests can
//    slip a few extra attempts through before the count catches up. That is still
//    a handful, not 8 per instance.
//  - If Blobs cannot be reached the login must still work, so each operation falls
//    back to this instance's memory. An outage weakens the limit; it never locks
//    anyone out.
//
// The key is a hash of the IP, so the store holds no raw addresses. Records of
// clients who stop trying are overwritten by their next failure and are otherwise
// a few bytes each.

import { createHash } from 'node:crypto';
import { getStore } from '@netlify/blobs';

export const LOGIN_WINDOW_MS = 15 * 60 * 1000;
export const LOGIN_MAX_FAILURES = 8;

interface Attempts {
  count: number;
  firstAt: number;
}

const memory = new Map<string, Attempts>();

function store() {
  return getStore({ name: 'admin-login-attempts', consistency: 'strong' });
}

function keyFor(clientId: string): string {
  return createHash('sha256').update(clientId).digest('hex').slice(0, 32);
}

function live(
  entry: Attempts | null | undefined,
  now: number
): Attempts | null {
  if (!entry || typeof entry.count !== 'number') return null;
  return now - entry.firstAt > LOGIN_WINDOW_MS ? null : entry;
}

async function read(key: string): Promise<Attempts | null> {
  try {
    return ((await store().get(key, { type: 'json' })) as Attempts) ?? null;
  } catch (err) {
    console.warn('[admin-login] attempts store unreadable, using memory:', err);
    return memory.get(key) ?? null;
  }
}

async function write(key: string, value: Attempts): Promise<void> {
  memory.set(key, value);
  try {
    await store().setJSON(key, value);
  } catch (err) {
    console.warn(
      '[admin-login] attempts store unwritable, kept in memory:',
      err
    );
  }
}

/** Seconds until this client may try again, or 0 when it may. */
export async function loginBlockedFor(
  clientId: string,
  now = Date.now()
): Promise<number> {
  const entry = live(await read(keyFor(clientId)), now);
  if (!entry || entry.count < LOGIN_MAX_FAILURES) return 0;
  return Math.max(1, Math.ceil((entry.firstAt + LOGIN_WINDOW_MS - now) / 1000));
}

export async function recordLoginFailure(
  clientId: string,
  now = Date.now()
): Promise<void> {
  const key = keyFor(clientId);
  const entry = live(await read(key), now);
  await write(
    key,
    entry ? { ...entry, count: entry.count + 1 } : { count: 1, firstAt: now }
  );
}

export async function clearLoginFailures(clientId: string): Promise<void> {
  const key = keyFor(clientId);
  memory.delete(key);
  try {
    await store().delete(key);
  } catch (err) {
    console.warn('[admin-login] could not clear attempts:', err);
  }
}

/** For tests: forget this instance's memory. */
export function resetLoginAttemptsMemory(): void {
  memory.clear();
}
