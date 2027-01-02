/**
 * Which post the home page draws big: one choice for the whole site, kept apart
 * from the posts, so choosing one always lets go of the last.
 */
import { getStore } from '@netlify/blobs';
import { readIndex } from './store';

export interface BigCard {
  /** The chosen post. Null, or a post that is not live, is the newest post. */
  id: string | null;
  /** A draft chosen to take over from `id` once it is published. */
  next: string | null;
}

/** A published post, as the index or a record has it. */
interface Live {
  id: string;
  /** Ticked on the post itself, which is how this was chosen before. */
  featured: boolean;
}

const KEY = 'big-card';
const settings = () =>
  getStore({ name: 'site-content-settings', consistency: 'strong' });

/** What is stored; null if nobody has chosen since there was one choice. */
export const readStored = (): Promise<BigCard | null> =>
  settings().get(KEY, { type: 'json' });

/**
 * The choice as it stands. `live` is the published posts, newest first. Until
 * the first choice is saved, the newest post ticked the old way keeps it.
 */
export function settle(stored: BigCard | null, live: Live[]): BigCard {
  if (!stored) {
    return { id: live.find((post) => post.featured)?.id ?? null, next: null };
  }
  // Worked out here, so that publishing has nothing more to save.
  return live.some((post) => post.id === stored.next)
    ? { id: stored.next, next: null }
    : stored;
}

export async function getBigCard(): Promise<BigCard> {
  const [stored, index] = await Promise.all([readStored(), readIndex()]);
  return settle(
    stored,
    index.filter((entry) => entry.kind === 'post')
  );
}

const without = (card: BigCard, id: string): BigCard => ({
  id: card.id === id ? null : card.id,
  next: card.next === id ? null : card.next,
});

async function save(card: BigCard): Promise<void> {
  // Rejects if it was not written: unlike a conditional write, see `store.ts`.
  await settings().setJSON(KEY, card);
}

/** Give the big card to a post, or take it away from that post. */
export async function chooseBigCard(
  post: { id: string; live: boolean },
  on: boolean
): Promise<void> {
  const rest = without(await getBigCard(), post.id);
  if (!on) return save(rest);
  await save(post.live ? { ...rest, id: post.id } : { ...rest, next: post.id });
}

/**
 * Runs `takeDown`, which takes a post off the site, and lets go of the choice
 * if it was that post, so that it does not come back with it. Who had it is
 * read first: afterwards the post is not in the index. Never fails the action:
 * a chosen post that is not live counts as no choice anyway.
 */
export async function releasingBigCard<T extends { ok: boolean }>(
  id: string,
  takeDown: () => Promise<T>
): Promise<T> {
  const before = await getBigCard().catch((error) => {
    console.error('[posts] Could not read the big card:', error);
    return null;
  });
  const result = await takeDown();
  if (result.ok && before && (before.id === id || before.next === id)) {
    await save(without(before, id)).catch((error) =>
      console.error('[posts] Could not let go of the big card:', error)
    );
  }
  return result;
}
