// @vitest-environment node
import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { AstroCookies } from 'astro';

const { records, store, failing } = vi.hoisted(() => {
  const records = new Map<string, unknown>();
  const failing = { value: false };
  const store = {
    setJSON: vi.fn(async (key: string, value: unknown) => {
      if (failing.value) throw new Error('blobs down');
      records.set(key, value);
    }),
    get: vi.fn(async (key: string) => {
      if (failing.value) throw new Error('blobs down');
      return records.get(key) ?? null;
    }),
    list: vi.fn(async ({ prefix }: { prefix: string }) => ({
      blobs: [...records.keys()]
        .filter((k) => k.startsWith(prefix))
        .map((key) => ({ key })),
    })),
    delete: vi.fn(async (key: string) => {
      records.delete(key);
    }),
  };
  return { records, store, failing };
});

vi.mock('@netlify/blobs', () => ({ getStore: vi.fn(() => store) }));
vi.mock('@/lib/admin/auth', () => ({ adminUserName: () => 'Tyler' }));

import {
  ACTIVITY_MAX_AGE_DAYS,
  ACTIVITY_MAX_RECORDS,
  lastChange,
  listActivity,
  recordActivity,
  type Activity,
} from '../activityLog';

const cookies = {} as AstroCookies;
const NOW = new Date('2026-11-29T18:00:00.000Z');

function seed(at: string, summary = 'did a thing'): string {
  const key = `log/${at}-abc123`;
  records.set(key, { at, who: 'Tyler', action: 'x', summary });
  return key;
}

describe('activity log (plan 253)', () => {
  beforeEach(() => {
    records.clear();
    failing.value = false;
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('records who did what, and when', async () => {
    await recordActivity(cookies, {
      action: 'banner.save',
      summary: 'Saved the announcement banner (on)',
    });
    const [[key, entry]] = [...records.entries()];
    expect(key).toMatch(/^log\/2026-11-29T18:00:00.000Z-[a-z0-9]+$/);
    expect(entry).toEqual({
      at: '2026-11-29T18:00:00.000Z',
      who: 'Tyler',
      action: 'banner.save',
      summary: 'Saved the announcement banner (on)',
    });
  });

  it('uses the name it is given, for a login that has no cookie yet', async () => {
    await recordActivity(cookies, {
      action: 'login',
      who: 'Travis',
      summary: 'Signed in',
    });
    expect([...records.values()][0]).toMatchObject({ who: 'Travis' });
  });

  it('keeps the target, and trims a long summary', async () => {
    await recordActivity(cookies, {
      action: 'order.ship',
      target: '12345678',
      summary: 'x'.repeat(500),
    });
    const entry = [...records.values()][0] as Activity;
    expect(entry.target).toBe('12345678');
    expect(entry.summary).toHaveLength(200);
  });

  it('two actions in the same millisecond do not overwrite each other', async () => {
    await recordActivity(cookies, { action: 'a', summary: 'one' });
    await recordActivity(cookies, { action: 'a', summary: 'two' });
    expect(records.size).toBe(2);
  });

  it('remembers the latest change to a settings page', async () => {
    await recordActivity(cookies, {
      action: 'hours.save',
      page: 'hours',
      summary: 'Saved the weekly hours',
    });
    vi.setSystemTime(new Date('2026-11-29T19:00:00.000Z'));
    await recordActivity(cookies, {
      action: 'hours.save',
      page: 'hours',
      summary: 'Saved the weekly hours again',
    });
    expect(await lastChange('hours')).toMatchObject({
      at: '2026-11-29T19:00:00.000Z',
      summary: 'Saved the weekly hours again',
    });
    expect(await lastChange('banner')).toBeNull();
  });

  it('writes no "last changed" record for an action with no page', async () => {
    await recordActivity(cookies, { action: 'order.ship', summary: 'x' });
    expect([...records.keys()].some((k) => k.startsWith('last/'))).toBe(false);
  });

  it('never throws when it cannot write, and says so in the log', async () => {
    failing.value = true;
    await expect(
      recordActivity(cookies, { action: 'banner.save', summary: 'x' })
    ).resolves.toBeUndefined();
    expect(console.error).toHaveBeenCalled();
  });

  it('lastChange gives null rather than throwing when Blobs is down', async () => {
    failing.value = true;
    expect(await lastChange('hours')).toBeNull();
  });

  it('lists newest first and honours the limit', async () => {
    seed('2026-11-27T10:00:00.000Z', 'old');
    seed('2026-11-29T10:00:00.000Z', 'newest');
    seed('2026-11-28T10:00:00.000Z', 'middle');
    expect((await listActivity()).map((a) => a.summary)).toEqual([
      'newest',
      'middle',
      'old',
    ]);
    expect(await listActivity(2)).toHaveLength(2);
  });

  it('deletes records older than 90 days when listing, and does not show them', async () => {
    const oldAt = new Date(
      NOW.getTime() - (ACTIVITY_MAX_AGE_DAYS + 1) * 86_400_000
    ).toISOString();
    const keptAt = new Date(
      NOW.getTime() - (ACTIVITY_MAX_AGE_DAYS - 1) * 86_400_000
    ).toISOString();
    const oldKey = seed(oldAt, 'too old');
    seed(keptAt, 'recent enough');
    expect((await listActivity()).map((a) => a.summary)).toEqual([
      'recent enough',
    ]);
    expect(records.has(oldKey)).toBe(false);
  });

  it('keeps only the newest 500', async () => {
    for (let i = 0; i < ACTIVITY_MAX_RECORDS + 3; i++) {
      const at = new Date(NOW.getTime() - (i + 1) * 60_000).toISOString();
      seed(at, `n${i}`);
    }
    const shown = await listActivity(1000);
    expect(shown).toHaveLength(ACTIVITY_MAX_RECORDS);
    expect(shown[0].summary).toBe('n0');
    expect(records.size).toBe(ACTIVITY_MAX_RECORDS);
  });
});
