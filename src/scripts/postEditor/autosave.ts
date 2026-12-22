/**
 * Saves the post editor's content shortly after typing stops (plan 259). A copy
 * is kept on the device until the server confirms it, so a lost connection, a
 * signed-out session or a closed tab loses nothing.
 */
import type { PostContent } from '@/lib/posts/types';

export type SaveState =
  'saved' | 'saving' | 'offline' | 'signed-out' | 'conflict' | 'error';

interface SaveBody {
  id: string;
  etag: string;
  content: PostContent;
}

/**
 * `Accept` makes a signed-out save a 401, not a redirect to a 200 login page.
 * A request a weak connection leaves hanging is given up, or nothing would be
 * sent after it.
 */
export const sendSave = (body: SaveBody): Promise<Response> =>
  fetch('/api/admin/post-save', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout?.(30_000), // Missing on old phones.
  });

/** Storage can throw (full, private mode). Saving to the server goes on. */
function quietly<T>(run: () => T): T | null {
  try {
    return run();
  } catch {
    return null;
  }
}

/** A device copy, or null for anything that is not one. */
const parseCopy = (raw: string | null) =>
  quietly(() => {
    const { content, at } = JSON.parse(raw!);
    return content?.doc
      ? { raw: raw!, content: content as PostContent, at: Number(at) || 0 }
      : null;
  });

/** Content on its way, with the number of the change that typed it. */
interface Save {
  content: PostContent;
  changes: number;
}

export function createAutosave({
  id,
  etag,
  delayMs = 1500,
  send,
  storage,
  onState,
}: {
  id: string;
  etag: string;
  delayMs?: number;
  send: (body: SaveBody) => Promise<Response>;
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  /** `onDevice` is false when the newest text could not be kept on the device. */
  onState: (state: SaveState, onDevice: boolean) => void;
}) {
  const key = `post-draft:${id}`;
  // A list of the copies set aside before `key` was written over.
  const earlierKey = `${key}:earlier`;

  /** Throws with storage, so a list that cannot be read is not written over. */
  function setAside(): string[] {
    const found = storage.getItem(earlierKey);
    const list = quietly(() => JSON.parse(found ?? '[]'));
    return Array.isArray(list) ? list : [];
  }

  function keepAside(list: string[]) {
    if (list.length) storage.setItem(earlierKey, JSON.stringify(list));
    else storage.removeItem(earlierKey);
  }

  function unlist(raw: string) {
    const list = setAside();
    if (list.includes(raw)) keepAside(list.filter((other) => other !== raw));
  }

  /** Removes one copy, wherever it is now. Every other copy stays. */
  function forget(raw: string) {
    quietly(() => {
      if (storage.getItem(key) === raw) storage.removeItem(key);
    });
    quietly(() => unlist(raw));
  }

  // What earlier visits, or another tab, left unconfirmed: newest first.
  let unseen = [
    ...new Set([
      ...(quietly(setAside) ?? []),
      quietly(() => storage.getItem(key)),
    ]),
  ]
    .map(parseCopy)
    .filter((found) => found !== null)
    .sort((a, b) => b.at - a.at);

  let current = etag;
  let latest: PostContent | null = null; // null once the server has it
  let changes = 0;
  let copy: string | null = null; // what this visit last put under `key`
  let onDevice = true;
  let unanswered: Save | null = null; // sent, and the server may have it
  let state: SaveState = 'saved';
  let reportedOnDevice = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let sending: Promise<void> | null = null;
  let again = false; // asked to send while a send was on its way

  function setState(next: SaveState) {
    if (next === state && onDevice === reportedOnDevice) return;
    state = next;
    reportedOnDevice = onDevice;
    onState(next, onDevice);
  }

  /** Puts `content` under `key`. False if it could not be. */
  function keep(content: PostContent): boolean {
    const kept = quietly(() => {
      const held = storage.getItem(key);
      const previous = copy;
      // Not what this visit put there: an earlier visit's, or another tab's.
      const foreign = held !== previous;
      // Throws before `key` is written if it cannot be set aside.
      if (foreign && parseCopy(held)) {
        keepAside([...new Set([...setAside(), held!])]);
      }
      const next = JSON.stringify({ content, at: Date.now() });
      storage.setItem(key, next);
      copy = next;
      // Another tab set this visit's last copy aside; this one replaces it.
      if (foreign && previous) quietly(() => unlist(previous));
      return true;
    });
    return kept ?? false;
  }

  /** One request. True if the server took it. */
  async function attempt(save: Save): Promise<boolean> {
    let response: Response;
    try {
      response = await send({ id, etag: current, content: save.content });
    } catch {
      unanswered = save;
      setState('offline');
      return false;
    }
    const { status } = response;
    const body =
      status === 200 ? await response.json().catch(() => null) : null;
    if (body?.ok !== true || typeof body.etag !== 'string' || !body.etag) {
      // The server may have taken it. Asked again with the same etag, it then
      // answers with its own (post-save accepts content it already holds). A
      // 401 says nothing about an earlier try.
      if (status === 200 || status >= 500) unanswered = save;
      else if (status === 422) unanswered = null;
      if (status === 401) setState('signed-out');
      else setState(status === 409 ? 'conflict' : 'error');
      return false;
    }

    unanswered = null;
    current = body.etag;
    if (changes !== save.changes) {
      setState('saving');
    } else {
      latest = null;
      if (copy) forget(copy);
      setState('saved');
    }
    return true;
  }

  async function run() {
    do {
      again = false;
      // Before anything newer, or a save the server took reads as a conflict.
      if (unanswered && !(await attempt(unanswered))) return;
      if (latest && !(await attempt({ content: latest, changes }))) return;
    } while (again && latest);
  }

  /** Resolves once what was typed so far is saved, or a save has failed. */
  function flush(): Promise<void> {
    clearTimeout(timer);
    if (sending) {
      again = true;
      return sending;
    }
    // After a conflict every save would be refused.
    if (!latest || state === 'conflict') return Promise.resolve();
    sending = run().finally(() => {
      sending = null;
    });
    return sending;
  }

  return {
    change(content: PostContent): void {
      changes++;
      // A copy: what is sent again must not move. No `structuredClone`, which
      // old phones lack.
      latest = JSON.parse(JSON.stringify(content)) as PostContent;
      onDevice = keep(latest);
      // A failure stays on screen until a save works.
      setState(state === 'saved' ? 'saving' : state);
      if (state === 'conflict') return;
      clearTimeout(timer);
      timer = setTimeout(() => void flush(), delayMs);
    },
    flush,
    /** The newest device copy left unconfirmed and not yet discarded. */
    recovered: (): PostContent | null => unseen[0]?.content ?? null,
    /** Removes the copy `recovered()` showed; it then offers the next. */
    discardRecovered(): void {
      const [shown, ...rest] = unseen;
      if (!shown) return;
      unseen = rest;
      // Once this visit has typed, `key` is left alone. If what was typed could
      // not be kept, the copy shown may be the only one of a restored text.
      if (changes === 0) forget(shown.raw);
      else if (onDevice) quietly(() => unlist(shown.raw));
    },
    etag: (): string => current,
  };
}
