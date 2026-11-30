// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  SHARED_ACCOUNT_NAME,
  adminAccounts,
  matchAccount,
  passwordOf,
} from '../accounts';

const accounts = (json: unknown) =>
  vi.stubEnv('ADMIN_ACCOUNTS', JSON.stringify(json));

describe('admin accounts (plan 254)', () => {
  beforeEach(() => {
    vi.stubEnv('ADMIN_ACCOUNTS', '');
    vi.stubEnv('ADMIN_PASSWORD', '');
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('has no accounts when nothing is configured', () => {
    expect(adminAccounts()).toEqual([]);
    expect(matchAccount('anything')).toBeNull();
  });

  it('keeps the shared password working as "Admin"', () => {
    vi.stubEnv('ADMIN_PASSWORD', 'shared-pass');
    expect(adminAccounts()).toEqual([
      { name: SHARED_ACCOUNT_NAME, password: 'shared-pass' },
    ]);
    expect(matchAccount('shared-pass')?.name).toBe('Admin');
    expect(matchAccount('shared-pass ')).toBeNull();
  });

  it('names the person from the password they type', () => {
    accounts({ Tyler: 'tyler-pass', Travis: 'travis-pass' });
    expect(matchAccount('tyler-pass')?.name).toBe('Tyler');
    expect(matchAccount('travis-pass')?.name).toBe('Travis');
    expect(matchAccount('nobody')).toBeNull();
    expect(passwordOf('Tyler')).toBe('tyler-pass');
    expect(passwordOf('Nobody')).toBeUndefined();
  });

  it('accepts a named password and the shared one together, for the changeover', () => {
    accounts({ Tyler: 'tyler-pass' });
    vi.stubEnv('ADMIN_PASSWORD', 'shared-pass');
    expect(matchAccount('tyler-pass')?.name).toBe('Tyler');
    expect(matchAccount('shared-pass')?.name).toBe('Admin');
  });

  it('ignores a second account with a password already taken, and says so', () => {
    accounts({ Tyler: 'same', Travis: 'same' });
    expect(adminAccounts().map((a) => a.name)).toEqual(['Tyler']);
    expect(matchAccount('same')?.name).toBe('Tyler');
    expect(console.error).toHaveBeenCalledWith(
      expect.stringContaining('same password')
    );
  });

  it('lets a named "Admin" replace the shared password instead of doubling it', () => {
    accounts({ Admin: 'named-admin' });
    vi.stubEnv('ADMIN_PASSWORD', 'shared-pass');
    expect(adminAccounts()).toEqual([
      { name: 'Admin', password: 'named-admin' },
    ]);
  });

  it('skips empty and non-string passwords and blank names', () => {
    accounts({ Tyler: '', Travis: 5, ' ': 'x', Pat: 'pat-pass' });
    expect(adminAccounts()).toEqual([{ name: 'Pat', password: 'pat-pass' }]);
  });

  it('ignores ADMIN_ACCOUNTS that is not a JSON object, without throwing', () => {
    vi.stubEnv('ADMIN_ACCOUNTS', 'Tyler:pass');
    expect(adminAccounts()).toEqual([]);
    vi.stubEnv('ADMIN_ACCOUNTS', '["Tyler"]');
    expect(adminAccounts()).toEqual([]);
    expect(console.error).toHaveBeenCalled();
  });

  it('trims and caps a name', () => {
    accounts({ ['  ' + 'x'.repeat(60)]: 'pw' });
    expect(adminAccounts()[0].name).toHaveLength(40);
  });

  it('follows a changed password, not a stale copy', () => {
    accounts({ Tyler: 'old' });
    expect(matchAccount('old')?.name).toBe('Tyler');
    accounts({ Tyler: 'new' });
    expect(matchAccount('old')).toBeNull();
    expect(matchAccount('new')?.name).toBe('Tyler');
  });
});
