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
/** What `onState` said about the device copy, beside each state. */
let onDevice: boolean[];
const send = vi.fn<Parameters<typeof createAutosave>[0]['send']>();

const make = (delayMs?: number) =>
  createAutosave({
    id: 'p1',
    etag: 'e1',
    delayMs,
    send,
    storage,
    onState: (state, kept) => {
      states.push(state);
      onDevice.push(kept);
    },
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
  onDevice = [];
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
      base: 'e1',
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
      ['e1', 'A'],
      ['e2', 'AB'],
    ]);
    expect(states).toEqual(['saving', 'offline', 'saving', 'saved']);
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

/** post-save's rule: equal content is ok, else the etag must be the current one. */
function server() {
  const stored = { title: '', etag: 'e1', writes: 1 };
  return {
    stored,
    take: async ({ etag, content }: Parameters<typeof send>[0]) => {
      if (content.title === stored.title) return ok(stored.etag);
      if (etag !== stored.etag) return answer(409, { ok: false });
      stored.title = content.title;
      stored.etag = `e${++stored.writes}`;
      return ok(stored.etag);
    },
  };
}
type Take = ReturnType<typeof server>['take'];
type Lose = (take: Take, body: Parameters<Take>[0]) => Promise<Response>;

const offline = () => Promise.reject(new TypeError('offline'));
const answerLost: Lose = async (take, body) => {
  await take(body);
  return offline();
};

describe('a save that got no definite answer', () => {
  /** "Hel" is sent and loses its answer, then "Hello" is typed. */
  async function lose(how: Lose) {
    const remote = server();
    send.mockImplementation(remote.take);
    send.mockImplementationOnce((body) => how(remote.take, body));
    const autosave = make();
    autosave.change(content('Hel'));
    await wait();
    return { autosave, stored: remote.stored };
  }

  it.each<[string, Lose]>([
    ['the server took it and the answer was lost', answerLost],
    ['it never arrived', offline],
    [
      'a 503 after the write',
      async (take, body) => {
        await take(body);
        return answer(503, { ok: false });
      },
    ],
    [
      'a 200 that cannot be read',
      async (take, body) => {
        await take(body);
        return answer(200, '<!DOCTYPE html>');
      },
    ],
  ])('is no conflict when %s', async (_, how) => {
    const { autosave, stored } = await lose(how);

    autosave.change(content('Hello'));
    await wait();

    expect(stored.title).toBe('Hello');
    expect(autosave.etag()).toBe(stored.etag);
    expect(states).not.toContain('conflict');
    expect(states.at(-1)).toBe('saved');
    expect(storage.data.size).toBe(0);
  });

  it('is asked again first, with the old etag, then the newer text goes', async () => {
    const { autosave } = await lose(answerLost);

    autosave.change(content('Hello'));
    await wait();

    expect(sent()).toEqual([
      ['e1', 'Hel'],
      ['e1', 'Hel'],
      ['e2', 'Hello'],
    ]);
  });

  it('does not count, asked again, as saving the newer text', async () => {
    const { autosave, stored } = await lose(answerLost);
    send.mockImplementationOnce(async () => ok(stored.etag));
    send.mockImplementationOnce(offline);

    autosave.change(content('Hello'));
    await wait();

    expect(copy()).toBe('Hello');
    expect(states.at(-1)).toBe('offline');
    expect(autosave.etag()).toBe('e2');
  });

  it('still conflicts with a real edit from another device', async () => {
    const { autosave, stored } = await lose(answerLost);
    Object.assign(stored, { title: 'Theirs', etag: 'e9' });

    autosave.change(content('Hello'));
    await wait();

    expect(states.at(-1)).toBe('conflict');
    expect(stored.title).toBe('Theirs');
    expect(copy()).toBe('Hello');
  });

  it('is asked again after signing back in', async () => {
    const { autosave, stored } = await lose(answerLost);
    send.mockImplementationOnce(async () => answer(401, { ok: false }));
    autosave.change(content('Hello'));
    await wait();
    expect(states.at(-1)).toBe('signed-out');

    await autosave.flush();

    expect(stored.title).toBe('Hello');
    expect(states.at(-1)).toBe('saved');
  });

  it('is dropped once the server refuses its content', async () => {
    const { autosave } = await lose(offline);
    send.mockImplementationOnce(async () => answer(422, { ok: false }));
    autosave.change(content('Hello'));
    await wait();

    await autosave.flush();

    expect(sent().at(-1)).toEqual(['e1', 'Hello']);
    expect(states.at(-1)).toBe('saved');
  });

  it('sends what was passed, even if the caller changes it later', async () => {
    send.mockImplementationOnce(offline);
    const autosave = make();
    const typed = content('Hel');
    autosave.change(typed);
    await wait();

    typed.title = 'Hello';
    await autosave.flush();

    expect(sent().at(-1)).toEqual(['e1', 'Hel']);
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
    expect(onDevice).toEqual([false, false]);
  });

  it('is reported when it starts while a failure is already showing', async () => {
    send.mockImplementationOnce(offline);
    const autosave = make();
    autosave.change(content('A'));
    await wait();

    storage.setItem = broken;
    autosave.change(content('AB'));

    expect(states).toEqual(['saving', 'offline', 'offline']);
    expect(onDevice).toEqual([true, true, false]);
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

  /** Visit 2 ignores the offer of visit 1's text and loses its own too. */
  async function twoLostVisits() {
    await lostVisit('A');
    await lostVisit('B');
  }

  it('keeps both of two lost visits through more typing', async () => {
    await twoLostVisits();
    const third = make();
    expect(third.recovered()).toEqual(content('B'));

    third.change(content('C'));
    await wait();

    const fourth = make();
    expect(fourth.recovered()).toEqual(content('B'));
    fourth.discardRecovered();
    expect(fourth.recovered()).toEqual(content('A'));
  });

  it('offers the older one after the newer is discarded', async () => {
    await twoLostVisits();
    const third = make();

    third.discardRecovered();

    expect(third.recovered()).toEqual(content('A'));
    const fourth = make();
    expect(fourth.recovered()).toEqual(content('A'));
    fourth.discardRecovered();
    expect(fourth.recovered()).toBeNull();
    expect(storage.data.size).toBe(0);
  });

  it('keeps the older one through a restore of the newer', async () => {
    await twoLostVisits();
    const third = make();

    third.change(third.recovered()!);
    third.discardRecovered();
    await wait();

    expect(sent().at(-1)).toEqual(['e1', 'B']);
    expect(third.recovered()).toEqual(content('A'));
    const fourth = make();
    expect(fourth.recovered()).toEqual(content('A'));
    fourth.discardRecovered();
    expect(storage.data.size).toBe(0);
  });

  it('is not removed by a discard once another tab has written since', async () => {
    await lostVisit('Lost');
    const next = make();
    storage.setItem(
      KEY,
      JSON.stringify({ content: content('Theirs'), at: Date.now() })
    );

    next.discardRecovered();

    expect(copy()).toBe('Theirs');
  });

  it('stays where it is when it cannot be set aside', async () => {
    await lostVisit('Lost');
    const set = storage.setItem;
    storage.setItem = (key, value) => {
      if (key !== KEY) throw new DOMException('full', 'QuotaExceededError');
      set(key, value);
    };
    const next = make();

    next.change(content('New'));
    expect(onDevice.at(-1)).toBe(false);
    await wait();

    expect(sent().at(-1)).toEqual(['e1', 'New']);
    expect(copy()).toBe('Lost');
  });

  // The skipped write leaves the copy being restored as the only one.
  it('survives a restore when nothing can be written', async () => {
    await lostVisit('Lost');
    send.mockImplementation(offline);
    storage.setItem = () => {
      throw new DOMException('full', 'QuotaExceededError');
    };
    const next = make();

    next.change(next.recovered()!);
    next.discardRecovered();

    expect(copy()).toBe('Lost');
  });

  // A copy that was set aside is only in the list. Removing it makes the list
  // smaller, which full storage still allows.
  it('keeps a listed copy when its restore cannot be written', async () => {
    const listed = JSON.stringify({ content: content('Listed'), at: 1 });
    storage.setItem(`${KEY}:earlier`, JSON.stringify([listed]));
    send.mockImplementation(offline);
    storage.setItem = () => {
      throw new DOMException('full', 'QuotaExceededError');
    };
    const next = make();

    next.change(next.recovered()!);
    next.discardRecovered();

    expect(next.recovered()).toBeNull();
    expect(make().recovered()).toEqual(content('Listed'));
  });

  it("keeps a conflicted tab's text when another tab saves over it", async () => {
    send.mockImplementationOnce(async () => answer(409, { ok: false }));
    const first = make();
    const second = make();
    second.change(content('Second tab'));
    await wait();

    first.change(content('First tab'));
    await wait();

    expect(make().recovered()).toEqual(content('Second tab'));
  });

  it('leaves nothing behind when two tabs take turns and both save', async () => {
    const one = make();
    const two = make();

    one.change(content('A'));
    two.change(content('B'));
    one.change(content('AA'));
    two.change(content('BB'));
    await wait();

    expect(sent().map(([, title]) => title)).toEqual(['AA', 'BB']);
    expect(storage.data.size).toBe(0);
  });

  it.each(['not json', '{}', 'null'])('ignores a copy reading %s', (raw) => {
    storage.setItem(KEY, raw);

    expect(make().recovered()).toBeNull();
  });
});

describe('sendSave', () => {
  // Without Accept, a signed-out save follows a redirect to a 200 login page.
  it('posts JSON to post-save, asks for JSON back and gives up in 30 s', async () => {
    const fetch = vi.fn(async () => ok('e2'));
    const timeout = vi.spyOn(AbortSignal, 'timeout');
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
      signal: timeout.mock.results[0]!.value,
    });
    expect(timeout).toHaveBeenCalledExactlyOnceWith(30_000);
  });
});

describe('what the server says of a save', () => {
  const said: (string | undefined)[] = [];
  const listening = () =>
    createAutosave({
      id: 'p1',
      etag: 'e1',
      send,
      storage,
      onState: (_state, _kept, why) => said.push(why),
      onPublished: () => said.push('published'),
    });
  beforeEach(() => (said.length = 0));

  it('passes on why it was refused', async () => {
    send.mockImplementation(async () =>
      answer(422, { ok: false, message: 'Invalid link' })
    );
    const autosave = listening();

    autosave.change(content('Bad'));
    await wait();

    expect(said.at(-1)).toBe('Invalid link');
  });

  it('says when the draft went live without the editor hearing of it', async () => {
    send.mockImplementation(async () =>
      answer(200, { ok: true, etag: 'e3', published: true })
    );
    const autosave = listening();

    autosave.change(content('Typed after'));
    await wait();

    expect(said).toContain('published');
  });
});

describe('held while a publish is on its way', () => {
  it('keeps what is typed on the device and sends it afterwards', async () => {
    const autosave = make();
    autosave.pause();

    autosave.change(content('Typed meanwhile'));
    await wait(60_000);
    await autosave.flush();

    expect(send).not.toHaveBeenCalled();
    expect(copy()).toBe('Typed meanwhile');

    await autosave.resume();
    expect(sent()).toEqual([['e1', 'Typed meanwhile']]);
  });
});

describe('the device copy', () => {
  const kept = () => JSON.parse(storage.data.get(KEY)!);

  it('says when it was typed, and over which saved draft', async () => {
    vi.setSystemTime(new Date('2026-03-03T20:10:00Z'));
    send.mockImplementation(async () => {
      throw new TypeError('offline');
    });
    make().change(content('Lost'));

    const later = make();

    expect(later.recoveredFrom()).toEqual({
      at: Date.parse('2026-03-03T20:10:00Z'),
      base: 'e1',
    });
  });

  // Otherwise this phone's own save reads as another device's next visit.
  it('moves to the newer etag once an earlier part of it is saved', async () => {
    const first = held();
    send.mockImplementationOnce(() => first.promise);
    send.mockImplementation(() => new Promise(() => {}));
    const autosave = make();
    autosave.change(content('One'));
    await wait();
    autosave.change(content('Two'));
    expect(kept().base).toBe('e1');

    first.release(ok('e2'));
    await wait(0);

    expect(kept()).toMatchObject({ base: 'e2', content: { title: 'Two' } });
  });
});
