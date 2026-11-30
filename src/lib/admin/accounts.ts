// src/lib/admin/accounts.ts (plan 254)
//
// Who may sign in to admin. There used to be one shared password, so nothing
// could say who changed a setting or sent a customer an email. Now each person
// can have their own password, and the name goes into the session and the
// activity log (plan 253).
//
// Configuration, all in Netlify environment variables (the same place
// `ADMIN_PASSWORD` has always lived):
//
//   ADMIN_ACCOUNTS  a JSON object of name to password:
//                   {"Tyler":"a long phrase","Travis":"another long phrase"}
//   ADMIN_PASSWORD  the old shared password. Still works, and signs in as "Admin",
//                   so nothing breaks before the accounts are set. Remove it once
//                   everyone has their own.
//
// The login form is unchanged: it asks for a password only, and the password says
// who is signing in. That needs each password to be different, so a duplicate is
// ignored (the first one wins) and logged.
//
// Changing or removing one account's password signs out only that person: each
// session is signed with a key made from that account's password (auth.ts).

import { createHash, timingSafeEqual } from 'node:crypto';

export const SHARED_ACCOUNT_NAME = 'Admin';
const MAX_NAME_LENGTH = 40;

export interface AdminAccount {
  name: string;
  password: string;
}

let cache: { key: string; accounts: AdminAccount[] } | null = null;

function parseAccounts(raw: string | undefined): AdminAccount[] {
  if (!raw?.trim()) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    console.error(
      '[admin-accounts] ADMIN_ACCOUNTS is not valid JSON; ignoring it'
    );
    return [];
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    console.error('[admin-accounts] ADMIN_ACCOUNTS must be a JSON object');
    return [];
  }
  const accounts: AdminAccount[] = [];
  for (const [rawName, password] of Object.entries(parsed)) {
    const name = rawName.trim().slice(0, MAX_NAME_LENGTH);
    if (!name || typeof password !== 'string' || password === '') {
      console.error(`[admin-accounts] skipping an invalid entry for "${name}"`);
      continue;
    }
    accounts.push({ name, password });
  }
  return accounts;
}

/** Every account that can sign in, named ones first, then the shared password. */
export function adminAccounts(): AdminAccount[] {
  const raw = process.env.ADMIN_ACCOUNTS ?? '';
  const shared = process.env.ADMIN_PASSWORD ?? '';
  const key = `${raw}\u0000${shared}`;
  if (cache?.key === key) return cache.accounts;

  const accounts: AdminAccount[] = [];
  const seenNames = new Set<string>();
  const seenPasswords = new Set<string>();
  const candidates = [...parseAccounts(raw)];
  if (shared) candidates.push({ name: SHARED_ACCOUNT_NAME, password: shared });

  for (const account of candidates) {
    if (seenNames.has(account.name)) {
      console.error(
        `[admin-accounts] "${account.name}" is listed twice; ignoring the second`
      );
      continue;
    }
    if (seenPasswords.has(account.password)) {
      console.error(
        `[admin-accounts] "${account.name}" has the same password as another account, so it cannot sign in; give it its own`
      );
      continue;
    }
    seenNames.add(account.name);
    seenPasswords.add(account.password);
    accounts.push(account);
  }

  cache = { key, accounts };
  return accounts;
}

export function passwordOf(name: string): string | undefined {
  return adminAccounts().find((a) => a.name === name)?.password;
}

const digest = (value: string) => createHash('sha256').update(value).digest();

/**
 * The account whose password this is, or null. Compares against every account
 * with no early exit, so how long it takes does not say which account was close.
 */
export function matchAccount(submitted: string): AdminAccount | null {
  const wanted = digest(submitted);
  let found: AdminAccount | null = null;
  for (const account of adminAccounts()) {
    if (timingSafeEqual(wanted, digest(account.password)) && !found) {
      found = account;
    }
  }
  return found;
}
