// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { PostContent } from '@/lib/posts/types';
import { createAutosave, sendSave, type SaveState } from '../autosave';

const KEY = 'post-draft:p1';

const content = (title: string): PostContent => ({
  title,
  doc: { type: 'doc', content: [] },
  section: 'shop-news',
  event: false,
  featured: false,
  tags: [],
  summary: '',
  cover: null,
});

function memory() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
}

const answer = (status: number, body: unknown) =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status,
  });
const ok = (etag: string) => answer(200, { ok: true, etag });

/** A response the test lets through when it chooses. */
function held() {
  let release!: (response: Response) => void;
  const promise = new Promise<Response>((resolve) => (release = resolve));
  return { promise, release };
}

let storage: ReturnType<typeof memory>;
let states: SaveState[];
const send = vi.fn<Parameters<typeof createAutosave>[0]['send']>();

const make = (delayMs?: number) =>
  createAutosave({
    id: 'p1',
    etag: 'e1',
    delayMs,
    send,
    storage,
    onState: (state) => states.push(state),
  });

/** The title in the device copy, or null without one. */
const copy = (key = KEY): string | null => {
  const found = storage.data.get(key);
  return found ? JSON.parse(found).content.title : null;
};
const sent = () =>
  send.mock.calls.map(([body]) => [body.etag, body.content.title]);
const wait = (ms = 1500) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => {
  vi.useFakeTimers();
  storage = memory();
  states = [];
  send.mockReset();
  send.mockImplementation(async () => ok('e2'));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('a change', () => {
  it('is kept on the device at once and sent after 1500 ms', async () => {
    const autosave = make();

    autosave.change(content('A'));

    expect(JSON.parse(storage.data.get(KEY)!)).toEqual({
      content: content('A'),
      at: Date.now(),
    });
    await wait(1499);
    expect(send).not.toHaveBeenCalled();
    await wait(1);
    expect(send).toHaveBeenCalledExactlyOnceWith({
      id: 'p1',
      etag: 'e1',
      content: content('A'),
    });
    expect(autosave.etag()).toBe('e2');
    expect(states).toEqual(['saving', 'saved']);
    expect(copy()).toBeNull();
  });

  it('is sent once, with the last content, after several quick ones', async () => {
    const autosave = make();

    autosave.change(content('A'));
    await wait(1000);
    autosave.change(content('AB'));
    await wait(1000);
    autosave.change(content('ABC'));
    await wait();

    expect(sent()).toEqual([['e1', 'ABC']]);
  });

  it('waits the delay it is given', async () => {
    make(100).change(content('A'));

    await wait(100);

    expect(send).toHaveBeenCalledOnce();
  });
});

describe('typing while a save is on its way', () => {
  it('sends the later text next, over the new etag', async () => {
    const first = held();
    send.mockImplementationOnce(() => first.promise);
    send.mockImplementationOnce(async () => ok('e3'));
    const autosave = make();
    autosave.change(content('A'));
    await wait();

    autosave.change(content('AB'));
    first.release(ok('e2'));
    await wait(0);

    expect(copy()).toBe('AB');
    expect(states).toEqual(['saving']);
    await wait();
    expect(sent()).toEqual([
      ['e1', 'A'],
      ['e2', 'AB'],
    ]);
    expect(autosave.etag()).toBe('e3');
    expect(states).toEqual(['saving', 'saved']);
    expect(copy()).toBeNull();
  });

  it('sends it even when its delay ran out before the answer came', async () => {
    const first = held();
    send.mockImplementationOnce(() => first.promise);
    const autosave = make();
    autosave.change(content('A'));
    await wait();
    autosave.change(content('AB'));
    await wait(5000);
    expect(send).toHaveBeenCalledOnce();

    first.release(ok('e2'));
    await wait(0);

    expect(sent()).toEqual([
      ['e1', 'A'],
      ['e2', 'AB'],
    ]);
    expect(copy()).toBeNull();
  });
});

describe('flush', () => {
  it('sends at once, and only once', async () => {
    const autosave = make();
    autosave.change(content('A'));

    await autosave.flush();
    await wait();

    expect(sent()).toEqual([['e1', 'A']]);
  });

  it('resolves only when what was typed before it is saved', async () => {
    const first = held();
    send.mockImplementationOnce(() => first.promise);
    send.mockImplementationOnce(async () => ok('e3'));
    const autosave = make();
    autosave.change(content('A'));
    await wait();
    autosave.change(content('AB'));
    let done = false;
    const flushed = autosave.flush().then(() => (done = true));
    await wait(0);
    expect(done).toBe(false);

    first.release(ok('e2'));
    await flushed;

    expect(sent()).toEqual([
      ['e1', 'A'],
      ['e2', 'AB'],
    ]);
    expect(autosave.etag()).toBe('e3');
  });

  it('does nothing when there is nothing to save', async () => {
    await make().flush();

    expect(send).not.toHaveBeenCalled();
    expect(states).toEqual([]);
  });
});

describe('a save that did not work', () => {
  it.each<[string, SaveState, () => Promise<Response>]>([
    ['signed out', 'signed-out', async () => answer(401, { ok: false })],
    ['the store down', 'error', async () => answer(503, { ok: false })],
    ['content refused', 'error', async () => answer(422, { ok: false })],
    ['a login page', 'error', async () => answer(200, '<!DOCTYPE html>')],
    ['not ok', 'error', async () => answer(200, { ok: false, etag: 'e9' })],
    ['no etag', 'error', async () => answer(200, { ok: true })],
    ['no network', 'offline', () => Promise.reject(new TypeError('offline'))],
  ])(
    'keeps the copy and the etag on %s, and tries again',
    async (_, state, fail) => {
      send.mockImplementationOnce(fail);
      const autosave = make();
      autosave.change(content('A'));
      await wait();

      expect(states).toEqual(['saving', state]);
      expect(copy()).toBe('A');
      expect(autosave.etag()).toBe('e1');

      await autosave.flush();

      expect(sent()).toEqual([
        ['e1', 'A'],
        ['e1', 'A'],
      ]);
      expect(states).toEqual(['saving', state, 'saved']);
      expect(copy()).toBeNull();
    }
  );

  it('tries again after the next change, still saying what is wrong', async () => {
    send.mockImplementationOnce(() => Promise.reject(new TypeError('offline')));
    const autosave = make();
    autosave.change(content('A'));
    await wait();
    await wait(60_000);
    expect(send).toHaveBeenCalledOnce();

    autosave.change(content('AB'));
    expect(states).toEqual(['saving', 'offline']);
    await wait();

    expect(sent()).toEqual([
      ['e1', 'A'],
      ['e1', 'AB'],
    ]);
    expect(states).toEqual(['saving', 'offline', 'saved']);
  });

  it('stops sending after a conflict, and still keeps the newest text', async () => {
    send.mockImplementationOnce(async () => answer(409, { ok: false }));
    const autosave = make();
    autosave.change(content('A'));
    await wait();

    autosave.change(content('AB'));
    await wait(60_000);
    await autosave.flush();

    expect(send).toHaveBeenCalledOnce();
    expect(states).toEqual(['saving', 'conflict']);
    expect(copy()).toBe('AB');
  });
});

describe('storage that throws', () => {
  const broken = () => {
    throw new DOMException('full', 'QuotaExceededError');
  };

  it('does not stop the save', async () => {
    Object.assign(storage, {
      getItem: broken,
      setItem: broken,
      removeItem: broken,
    });
    const autosave = make();

    autosave.change(content('A'));
    await wait();
    autosave.discardRecovered();

    expect(sent()).toEqual([['e1', 'A']]);
    expect(states).toEqual(['saving', 'saved']);
  });

  it('leaves no older copy to be offered once the newer text is saved', async () => {
    const autosave = make();
    autosave.change(content('A'));
    storage.setItem = broken;
    autosave.change(content('AB'));
    await wait();

    expect(copy()).toBeNull();
  });
});

describe('a copy the server never confirmed', () => {
  /** A visit that typed and never reached the server. */
  async function lostVisit(title: string) {
    send.mockImplementationOnce(() => Promise.reject(new TypeError('offline')));
    const autosave = make();
    autosave.change(content(title));
    await wait();
  }

  it('is offered on the next visit', async () => {
    await lostVisit('Lost');

    expect(make().recovered()).toEqual(content('Lost'));
  });

  it('is not there after a save that worked', async () => {
    const autosave = make();
    autosave.change(content('A'));
    await wait();

    expect(make().recovered()).toBeNull();
  });

  it('survives typing before the writer has chosen', async () => {
    await lostVisit('Lost');
    const next = make();

    next.change(content('New'));
    await wait();

    expect(next.recovered()).toEqual(content('Lost'));
    expect(make().recovered()).toEqual(content('Lost'));
  });

  it('is gone once discarded', async () => {
    await lostVisit('Lost');
    const next = make();

    next.discardRecovered();

    expect(next.recovered()).toBeNull();
    expect(make().recovered()).toBeNull();
    expect(storage.data.size).toBe(0);
  });

  it('can be discarded after typing without losing the new text', async () => {
    await lostVisit('Lost');
    send.mockImplementation(() => Promise.reject(new TypeError('offline')));
    const next = make();
    next.change(content('New'));

    next.discardRecovered();

    expect(make().recovered()).toEqual(content('New'));
    expect(storage.data.size).toBe(1);
  });

  it('is left alone by a save from another open tab', async () => {
    const other = make();
    other.change(content('Mine'));
    storage.setItem(
      KEY,
      JSON.stringify({ content: content('Theirs'), at: Date.now() })
    );

    await wait();

    expect(copy()).toBe('Theirs');
  });

  it.each(['not json', '{}', 'null'])('ignores a copy reading %s', (raw) => {
    storage.setItem(KEY, raw);

    expect(make().recovered()).toBeNull();
  });
});

describe('sendSave', () => {
  // Without Accept, a signed-out save follows a redirect to a 200 login page.
  it('posts JSON to post-save and asks for JSON back', async () => {
    const fetch = vi.fn(async () => ok('e2'));
    vi.stubGlobal('fetch', fetch);
    const body = { id: 'p1', etag: 'e1', content: content('A') };

    await sendSave(body);

    expect(fetch).toHaveBeenCalledExactlyOnceWith('/api/admin/post-save', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(body),
    });
  });
});
