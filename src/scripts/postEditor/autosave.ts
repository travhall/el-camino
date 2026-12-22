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

/** `Accept` makes a signed-out save a 401, not a redirect to a 200 login page. */
export const sendSave = (body: SaveBody): Promise<Response> =>
  fetch('/api/admin/post-save', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(body),
  });

/** Storage can throw (full, private mode). Saving to the server goes on. */
function quietly<T>(run: () => T): T | null {
  try {
    return run();
  } catch {
    return null;
  }
}

const contentOf = (copy: string | null): PostContent | null =>
  quietly(() => {
    const content = JSON.parse(copy!)?.content;
    return content?.doc ? (content as PostContent) : null;
  });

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
  onState: (state: SaveState) => void;
}) {
  const key = `post-draft:${id}`;
  // Where an earlier visit's copy goes if typing starts before it is dealt with.
  const earlierKey = `${key}:earlier`;

  const earlier = quietly(
    () => storage.getItem(key) ?? storage.getItem(earlierKey)
  );
  let recovered = contentOf(earlier);

  let current = etag;
  let latest: PostContent | null = null; // null once the server has it
  let changes = 0;
  let copy: string | null = null; // what this visit last put under `key`
  let state: SaveState = 'saved';
  let timer: ReturnType<typeof setTimeout> | undefined;
  let sending: Promise<void> | null = null;
  let again = false; // asked to send while a send was on its way

  function setState(next: SaveState) {
    if (next === state) return;
    state = next;
    onState(next);
  }

  /** One request. True if the server took it. */
  async function attempt(content: PostContent): Promise<boolean> {
    const sent = changes;
    let response: Response;
    try {
      response = await send({ id, etag: current, content });
    } catch {
      setState('offline');
      return false;
    }
    const body =
      response.status === 200 ? await response.json().catch(() => null) : null;
    if (body?.ok !== true || typeof body.etag !== 'string' || !body.etag) {
      if (response.status === 401) setState('signed-out');
      else setState(response.status === 409 ? 'conflict' : 'error');
      return false;
    }

    current = body.etag;
    if (changes !== sent) {
      setState('saving');
    } else {
      latest = null;
      // Another tab's copy of this post is not ours to remove.
      quietly(() => {
        if (storage.getItem(key) === copy) storage.removeItem(key);
      });
      setState('saved');
    }
    return true;
  }

  async function run() {
    do {
      again = false;
      if (!(await attempt(latest!))) return;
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
      if (recovered && changes === 0) {
        quietly(() => storage.setItem(earlierKey, earlier!));
      }
      changes++;
      latest = content;
      quietly(() => {
        const next = JSON.stringify({ content, at: Date.now() });
        storage.setItem(key, next);
        copy = next;
      });
      if (state === 'conflict') return;
      // A failure stays on screen until a save works.
      if (state === 'saved') setState('saving');
      clearTimeout(timer);
      timer = setTimeout(() => void flush(), delayMs);
    },
    flush,
    /** The device copy an earlier visit left unconfirmed. */
    recovered: (): PostContent | null => recovered,
    discardRecovered(): void {
      recovered = null;
      quietly(() => {
        storage.removeItem(earlierKey);
        // Once this visit has typed, `key` holds its text.
        if (changes === 0) storage.removeItem(key);
      });
    },
    etag: (): string => current,
  };
}
