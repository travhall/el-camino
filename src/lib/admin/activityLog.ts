// src/lib/admin/activityLog.ts (plan 253)
//
// A short, append-only record of what was done in admin: who, when, and one plain
// sentence. It answers "who changed the hours?" and "did someone already send
// those back-in-stock emails?", which nothing could before.
//
// One Netlify Blobs record per action in the `admin-activity` store:
//   log/<ISO time>-<random>   { at, who, action, target?, summary }
//   last/<page>               the latest change to one settings page, for the
//                             "Last changed ... by ..." line
// ISO times sort as text, so listing the keys gives the log in order, and two
// actions in the same millisecond cannot overwrite each other.
//
// What goes in the summary: what was done and which order (its short id), never
// a customer's name, email or address. Those stay in Square.
//
// Recording never throws. An admin action must not fail, or appear to, because
// the log could not be written; the failure is logged instead.
//
// Retention: the newest 500 records, none older than 90 days. Old ones are
// deleted when the log is listed, so the store cannot grow without bound.
//
// This talks to Blobs directly rather than through BlobCache, for the reasons in
// CLAUDE.md (BlobCache swallows write errors and is off in development).

import { getStore } from '@netlify/blobs';
import type { AstroCookies } from 'astro';
import { adminUserName } from '@/lib/admin/auth';

export interface Activity {
  at: string; // ISO timestamp
  who: string;
  action: string; // machine-readable, e.g. 'banner.save'
  target?: string; // e.g. an order's short id
  summary: string; // one plain sentence
}

export const ACTIVITY_MAX_RECORDS = 500;
export const ACTIVITY_MAX_AGE_DAYS = 90;
const MAX_SUMMARY_LENGTH = 200;

function activityStore() {
  return getStore({ name: 'admin-activity', consistency: 'strong' });
}

export interface RecordInput {
  action: string;
  summary: string;
  target?: string;
  /** The settings page this changed, so it can show "Last changed ...". */
  page?: string;
  /** Overrides the signed-in name (the login route knows it before the cookie exists). */
  who?: string;
}

/** Record one admin action. Never throws. */
export async function recordActivity(
  cookies: AstroCookies,
  input: RecordInput
): Promise<void> {
  try {
    const entry: Activity = {
      at: new Date().toISOString(),
      who: input.who ?? adminUserName(cookies),
      action: input.action,
      summary: input.summary.slice(0, MAX_SUMMARY_LENGTH),
      ...(input.target ? { target: input.target } : {}),
    };
    const store = activityStore();
    const id = Math.random().toString(36).slice(2, 8);
    await store.setJSON(`log/${entry.at}-${id}`, entry);
    if (input.page) await store.setJSON(`last/${input.page}`, entry);
  } catch (err) {
    console.error('[admin-activity] could not record', input.action, err);
  }
}

/** Newest first. Also deletes what is past retention. Rejects if Blobs does. */
export async function listActivity(limit = 100): Promise<Activity[]> {
  const store = activityStore();
  const { blobs } = await store.list({ prefix: 'log/' });
  const keys = blobs
    .map((b) => b.key)
    .sort()
    .reverse();

  const cutoff = new Date(
    Date.now() - ACTIVITY_MAX_AGE_DAYS * 24 * 60 * 60 * 1000
  ).toISOString();
  // `log/` is 4 characters; the ISO time follows it
  const expired = keys.filter(
    (key, index) =>
      index >= ACTIVITY_MAX_RECORDS || key.slice(4, 4 + cutoff.length) < cutoff
  );
  if (expired.length > 0) {
    await Promise.all(
      expired.map((key) =>
        store.delete(key).catch((err) => {
          console.error('[admin-activity] could not prune', key, err);
        })
      )
    );
  }

  const keep = new Set(expired);
  const shown = keys.filter((key) => !keep.has(key)).slice(0, limit);
  const entries = await Promise.all(
    shown.map(
      (key) => store.get(key, { type: 'json' }) as Promise<Activity | null>
    )
  );
  return entries.filter((e): e is Activity => !!e);
}

/** The latest recorded change to one settings page, or null. Never rejects. */
export async function lastChange(page: string): Promise<Activity | null> {
  try {
    return (
      ((await activityStore().get(`last/${page}`, {
        type: 'json',
      })) as Activity | null) ?? null
    );
  } catch (err) {
    console.error('[admin-activity] could not read last change', page, err);
    return null;
  }
}
