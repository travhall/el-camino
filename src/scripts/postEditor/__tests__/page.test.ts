// @vitest-environment happy-dom
/** The editor page's wiring: saving, publishing, and what can go wrong. */
import {
  describe,
  it,
  expect,
  vi,
  beforeEach,
  afterEach,
  type MockInstance,
} from 'vitest';
import type { PostContent } from '@/lib/posts/types';
import { init as initConfirm } from '@/scripts/adminConfirm';
import { init } from '../index';

const ID = 'p1';
const KEY = `post-draft:${ID}`;

const content = (over: Partial<PostContent> = {}): PostContent => ({
  title: 'A post',
  doc: {
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Body' }] }],
  },
  section: 'shop-news',
  event: false,
  featured: false,
  tags: [],
  summary: '',
  cover: null,
  ...over,
});

/** The parts of the editor page the script uses. */
const PAGE = `
  <div data-post-editor>
    <a data-back href="/admin/content/posts">Posts</a>
    <p data-post-status></p>
    <p data-save-state></p>
    <a data-signed-out hidden href="/admin/login">Sign in</a>
    <a data-preview href="/admin/content/posts/preview/p1">Preview</a>
    <button type="button" data-publish>Publish</button>
    <button type="button" data-publish-confirmed hidden></button>
    <p data-notice hidden></p>
    <ul data-problems hidden></ul>
    <div data-conflict hidden>
      <p data-conflict-text></p>
      <button type="button" data-open-newer></button>
      <button type="button" data-keep-copy>Keep mine as a copy</button>
      <button type="button" data-copy-text hidden>Copy my text</button>
    </div>
    <div data-recovered hidden>
      <p data-recovered-text></p>
      <button type="button" data-restore></button>
      <button type="button" data-keep-recovered hidden></button>
      <button type="button" data-discard-recovered></button>
    </div>
    <textarea data-field="title"></textarea>
    <div data-editor></div>
    <select data-field="section">
      <option value="shop-news">Shop News</option>
      <option value="classic-vid">Classic Vid</option>
    </select>
    <input type="checkbox" data-field="event" />
    <input type="checkbox" data-big-card />
    <ul data-tag-list></ul>
    <input data-tag-input />
    <button type="button" data-tag-add></button>
    <datalist><option value="Summer Sale" data-slug="summer"></option></datalist>
    <textarea data-field="summary"></textarea>
    <div data-toolbar>
      <button type="button" data-command="bold"></button>
    </div>
    <form data-post-action action="/api/admin/post-discard" method="post">
      <input type="hidden" name="id" value="p1" />
      <input type="hidden" name="etag" value="e1" />
      <button type="submit">Discard changes</button>
    </form>
  </div>
  <div id="admin-toast" hidden>
    <p id="admin-toast-message"></p>
    <button id="admin-toast-action"></button>
    <button id="admin-toast-close"></button>
    <div id="admin-toast-progress"></div>
  </div>`;

const respond = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status });

const fetchMock = vi.fn();
const go = vi.fn();
const reload = vi.fn();
/** The tab the preview opens in. */
const tab = { location: { replace: vi.fn() }, close: vi.fn(), focus: vi.fn() };
const openTab = vi.fn(() => tab as unknown as Window);
let stop: (() => void) | undefined;
let saves = 0;

/** The server: every save is taken, every post publishes. */
function server(url: string) {
  if (url === '/api/admin/post-save') {
    return respond(200, { ok: true, etag: `s${++saves}` });
  }
  if (url === '/api/admin/post-publish') {
    return respond(200, { ok: true, etag: 'p', indexed: true });
  }
  return respond(200, { ok: true, id: 'copy1', etag: 'c1' });
}

function open({
  draft = content(),
  kind = 'post',
  published = null,
  noPick = false,
}: {
  draft?: PostContent;
  kind?: string;
  published?: PostContent | null;
  noPick?: boolean;
} = {}) {
  document.body.innerHTML = PAGE;
  const root = document.querySelector<HTMLElement>('[data-post-editor]')!;
  root.dataset.post = JSON.stringify({
    id: ID,
    etag: 'e1',
    kind,
    content: draft,
    published,
    noPick,
  });
  root.querySelector<HTMLTextAreaElement>('[data-field="title"]')!.value =
    draft.title;
  stop = init({ go, reload, openTab });
  return root;
}

const $ = <T extends HTMLElement = HTMLElement>(selector: string) =>
  document.querySelector<T>(selector)!;
const state = () => $('[data-save-state]').textContent;
const wait = (ms = 1500) => vi.advanceTimersByTimeAsync(ms);
const calls = (url: string) =>
  fetchMock.mock.calls.filter(([called]) => called === url);
const saved = () =>
  calls('/api/admin/post-save').map(
    ([, options]) =>
      JSON.parse(options.body) as { etag: string; content: PostContent }
  );

function type(selector: string, value: string, event = 'input') {
  const field = $<HTMLInputElement>(selector);
  field.value = value;
  field.dispatchEvent(new Event(event, { bubbles: true }));
}
const title = (value: string) => type('[data-field="title"]', value);
const click = async (selector: string) => {
  $(selector).click();
  await wait(0);
};
const offline = () =>
  fetchMock.mockImplementation(async () => {
    throw new TypeError('offline');
  });
const copyOnDevice = (value: PostContent, key = KEY) =>
  localStorage.setItem(
    key,
    JSON.stringify(
      key === KEY
        ? { content: value, at: 2, base: 'e1' }
        : [JSON.stringify({ content: value, at: 1, base: 'e1' })]
    )
  );

/** A phone that cannot keep a copy. */
const fullStorage = () =>
  vi.stubGlobal('localStorage', {
    getItem: () => null,
    removeItem: () => {},
    setItem: () => {
      throw new DOMException('full', 'QuotaExceededError');
    },
  });
/** Whether closing or leaving the page now would ask first. */
const guarded = () => {
  const leaving = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(leaving);
  return leaving.defaultPrevented;
};

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  saves = 0;
  go.mockReset();
  reload.mockReset();
  openTab.mockClear();
  tab.location.replace.mockClear();
  tab.close.mockClear();
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url: string) => server(url));
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  stop?.();
  document.body.innerHTML = '';
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('saving', () => {
  it('sends nothing for a post that is only opened', async () => {
    open();
    await wait();
    window.dispatchEvent(new Event('online'));
    await wait(0);

    // Nothing was saved, so it does not say so.
    expect(state()).toBe('');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('saves what is typed, and says so', async () => {
    open();

    title('New title');
    expect(state()).toBe('Saving…');
    await wait();

    expect(state()).toBe('Saved ✓');
    expect(saved()).toEqual([
      { id: ID, etag: 'e1', content: content({ title: 'New title' }) },
    ]);
  });

  it('saves the settings, keeping the address of a tag already in use', async () => {
    open();

    type('[data-field="section"]', 'classic-vid', 'change');
    type('[data-field="summary"]', 'Short');
    type('[data-tag-input]', 'summer sale, Über Décks, event', 'change');
    await wait();

    expect(saved().at(-1)!.content).toEqual(
      content({
        section: 'classic-vid',
        summary: 'Short',
        event: true,
        tags: [
          { name: 'Summer Sale', slug: 'summer' },
          { name: 'Über Décks', slug: 'über-décks' },
        ],
      })
    );
  });

  it('drops the event tag when the Event box is unticked', async () => {
    const tag = { name: 'event', slug: 'event' };
    open({ draft: content({ event: true, tags: [tag] }) });
    expect($('[data-tag-list]').children).toHaveLength(0);

    $<HTMLInputElement>('[data-field="event"]').checked = false;
    $('[data-field="event"]').dispatchEvent(new Event('change'));
    await wait();

    expect(saved().at(-1)!.content.tags).toEqual([]);
  });

  it('removes a tag with its button', async () => {
    open({ draft: content({ tags: [{ name: 'Decks', slug: 'decks' }] }) });

    await click('[aria-label="Remove tag Decks"]');
    await wait();

    expect(saved().at(-1)!.content.tags).toEqual([]);
  });

  it.each(['pagehide', 'online'])('saves at once on %s', async (event) => {
    open();
    title('Now');

    window.dispatchEvent(new Event(event));
    await wait(0);

    expect(saved()).toHaveLength(1);
  });

  it('saves at once when the screen is left or come back to', async () => {
    open();
    title('Now');

    document.dispatchEvent(new Event('visibilitychange'));
    await wait(0);

    expect(saved()).toHaveLength(1);
  });

  it('says the text is kept on the phone without a connection', async () => {
    offline();
    open();

    title('Offline');
    await wait();

    expect(state()).toBe('No connection. Kept on this phone.');
  });

  it('does not say so when the phone could not keep it', async () => {
    offline();
    fullStorage();
    open();

    title('Offline');
    await wait();

    expect(state()).toBe('No connection. Not saved: keep this page open.');
  });

  it('offers to sign in when signed out', async () => {
    fetchMock.mockImplementation(async () => respond(401, { ok: false }));
    open();

    title('Out');
    await wait();

    expect(state()).toBe('Signed out. Sign in, then come back.');
    expect($('[data-signed-out]').hidden).toBe(false);
  });
});

describe('a post changed somewhere else', () => {
  const conflict = () =>
    fetchMock.mockImplementation(async (url: string) =>
      url === '/api/admin/post-save'
        ? respond(409, { ok: false, reason: 'conflict' })
        : server(url)
    );

  it('offers the newer one', async () => {
    conflict();
    open();
    title('Mine');
    await wait();

    expect($('[data-conflict]').hidden).toBe(false);
    await click('[data-open-newer]');

    expect(reload).toHaveBeenCalled();
  });

  it('keeps mine as a copy, with what was typed since', async () => {
    conflict();
    open();
    title('Mine');
    await wait();
    title('Mine, still typing');

    await click('[data-keep-copy]');

    const [, options] = calls('/api/admin/post-create')[0];
    expect(JSON.parse(options.body).content.title).toBe('Mine, still typing');
    expect(go).toHaveBeenCalledWith('/admin/content/posts/copy1');
  });

  it('says why a copy could not be made', async () => {
    conflict();
    open();
    title('Mine');
    await wait();
    offline();

    await click('[data-keep-copy]');

    expect($('[data-notice]').textContent).toBe('No connection. Try again.');
    expect(go).not.toHaveBeenCalled();
  });
});

describe('what a changed post says about the text typed here', () => {
  let stopConfirm: () => void;
  const ask = vi.fn<(message: string) => boolean>();

  beforeEach(() => {
    ask.mockReset();
    stopConfirm = initConfirm();
    vi.stubGlobal('confirm', ask);
  });
  afterEach(() => stopConfirm());

  const refuse = (route: string) =>
    fetchMock.mockImplementation(async (url: string) =>
      url === route
        ? respond(409, { ok: false, reason: 'conflict' })
        : server(url)
    );
  const said = () => $('[data-conflict-text]').textContent;

  it('is kept on the phone, so opening the newer one asks nothing', async () => {
    refuse('/api/admin/post-save');
    open();
    title('Mine');
    await wait();

    expect(said()).toContain('is kept on this phone');
    await click('[data-open-newer]');

    expect(ask).not.toHaveBeenCalled();
    expect(reload).toHaveBeenCalled();
  });

  it('is not kept when the phone could not, and asks before dropping it', async () => {
    fullStorage();
    refuse('/api/admin/post-save');
    open();
    title('Mine');
    await wait();

    expect(said()).toContain('could not be kept on this phone');
    expect(said()).not.toContain('is kept on this phone');

    ask.mockReturnValueOnce(false);
    await click('[data-open-newer]');
    expect(ask).toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();

    ask.mockReturnValueOnce(true);
    await click('[data-open-newer]');
    expect(reload).toHaveBeenCalled();
    // Already asked: the browser does not ask again.
    expect(guarded()).toBe(false);
  });

  it('was all saved when it is publishing that was refused', async () => {
    fullStorage();
    refuse('/api/admin/post-publish');
    open();

    ask.mockReturnValueOnce(true); // Yes, publish.
    await click('[data-publish]');
    ask.mockClear();

    expect($('[data-conflict]').hidden).toBe(false);
    expect(said()).toContain('Nothing you typed here is waiting to be saved');
    expect(said()).toContain('so this was not published');
    expect(said()).not.toContain('this phone');
    await click('[data-open-newer]');
    expect(ask).not.toHaveBeenCalled();
    expect(reload).toHaveBeenCalled();
  });
});

describe('typing while a publish is refused', () => {
  it.each([
    ['is kept on this phone', () => {}],
    ['could not be kept on this phone', fullStorage],
  ])('says the newer text %s, not that all was saved', async (text, phone) => {
    let answer!: (response: Response) => void;
    fetchMock.mockImplementation((url: string) =>
      url === '/api/admin/post-publish'
        ? new Promise<Response>((resolve) => (answer = resolve))
        : Promise.resolve(server(url))
    );
    phone();
    open();
    await click('[data-publish]');
    await click('[data-publish-confirmed]');

    title('Typed while it was publishing');
    answer(respond(409, { ok: false, reason: 'conflict' }));
    await wait(0);

    const said = $('[data-conflict-text]').textContent;
    expect(said).toContain(text);
    expect(said).not.toContain('waiting to be saved');
  });
});

// The first try may have landed, and another device saved before the next.
describe('a refusal after a publish that got no answer', () => {
  const MAY = 'It may have been published: check the post.';
  const conflict = { ok: false, reason: 'conflict' };
  const text = () => $('[data-conflict-text]').textContent;
  const notice = () => $('[data-notice]').textContent;

  /** Each publish takes the next answer; null is none at all. */
  function answers(...next: ([number, unknown] | null)[]) {
    fetchMock.mockImplementation(async (url: string) => {
      if (url !== '/api/admin/post-publish') return server(url);
      const answer = next.shift();
      if (!answer) throw new TypeError('no answer');
      return respond(...answer);
    });
  }
  const publishTwice = async () => {
    await click('[data-publish]');
    await wait(2000);
  };

  it.each([
    ['asked again at once', [null, [409, conflict]]],
    ['pressed again later', [null, null, [409, conflict]]],
  ])('does not say it was not published, %s', async (_how, given) => {
    answers(...(given as ([number, unknown] | null)[]));
    open();

    await publishTwice();
    if (given.length > 2) await click('[data-publish]');

    expect($('[data-conflict]').hidden).toBe(false);
    expect(text()).toContain(MAY);
    expect(text()).toContain('Nothing you typed here is waiting to be saved');
    expect(text()).not.toContain('not published');
  });

  it('says so too when the save before publishing is refused', async () => {
    answers(null, null);
    open();
    await publishTwice();
    fetchMock.mockImplementation(async () => respond(409, conflict));
    title('Typed since');
    await wait();

    expect(text()).toContain(MAY);
    await click('[data-publish]');

    expect(notice()).toContain(MAY);
    expect(notice()).not.toContain('Not published');
  });

  it.each([
    [401, { ok: false }],
    [422, { ok: false, problems: ['Add a title'] }],
    [503, { ok: false, message: 'Try again.' }],
    [503, {}],
  ])('says so with an answer of %i', async (status, body) => {
    answers(null, [status, body]);
    open();

    await publishTwice();

    expect(notice()).toContain(MAY);
    expect(notice()).not.toContain('could not be published');
  });

  it('is sure again once a save finds it went live', async () => {
    answers(null, null, [409, conflict]);
    open();
    await publishTwice();
    fetchMock.mockImplementation(async (url: string) =>
      url === '/api/admin/post-save'
        ? respond(200, { ok: true, etag: 's9', published: true })
        : respond(409, conflict)
    );
    title('Typed since');
    await wait();

    await click('[data-publish]');

    expect(text()).toContain('so this was not published');
    expect(text()).not.toContain(MAY);
  });
});

describe('text that is neither saved nor kept', () => {
  it('keeps the writer on the page at "Posts", and says why', async () => {
    fullStorage();
    offline();
    open();
    title('Only here');

    await click('[data-back]');

    expect(go).not.toHaveBeenCalled();
    expect($('[data-notice]').textContent).toContain('keep this page open');
    expect(guarded()).toBe(true);
  });

  it('does so while the save is still on its way', async () => {
    fullStorage();
    fetchMock.mockImplementation(() => new Promise(() => {}));
    open();
    title('Only here');

    await click('[data-back]');
    await wait(3000);

    expect(go).not.toHaveBeenCalled();
    expect($('[data-notice]').textContent).toContain('Still saving');
  });

  it('lets the writer go once the server has it', async () => {
    fullStorage();
    open();
    title('Saved after all');

    await click('[data-back]');

    expect(go).toHaveBeenCalledWith('/admin/content/posts');
    expect(guarded()).toBe(false);
  });

  it('lets the writer go when the phone has it', async () => {
    offline();
    open();
    title('On the phone');

    await click('[data-back]');

    expect(go).toHaveBeenCalledWith('/admin/content/posts');
    expect(guarded()).toBe(false);
  });

  it('does not ask on leaving a post only opened', () => {
    fullStorage();
    open();

    expect(guarded()).toBe(false);
  });
});

describe('publishing with unsaved text found on the phone', () => {
  // Publishing now would put the older draft live.
  it('waits for it to be restored or discarded', async () => {
    copyOnDevice(content({ title: 'Lost' }));
    open();

    await click('[data-publish]');

    expect(calls('/api/admin/post-publish')).toEqual([]);
    expect($('[data-publish-confirmed]').dataset.confirm).toBeUndefined();
    expect($('[data-notice]').textContent).toContain(
      'Restore or discard the unsaved text first'
    );

    await click('[data-discard-recovered]');
    expect($('[data-notice]').hidden).toBe(true);
    await click('[data-publish]');
    expect(calls('/api/admin/post-publish')).toHaveLength(1);
  });
});

describe('the big card switch', () => {
  const box = () => $<HTMLInputElement>('[data-big-card]');
  const toast = () => $('#admin-toast-message').textContent;

  it.each([
    ['a live post', content(), 'Picked as the big card on home.'],
    ['a draft', null, 'It will be the big card on home once you publish.'],
  ])('confirms switching %s on, then off', async (_, published, said) => {
    open({ published });

    await click('[data-big-card]');
    expect(toast()).toBe(said);

    await click('[data-big-card]');
    expect(toast()).toBe('No longer picked as the big card.');
  });

  it('saves by itself, leaving the post alone', async () => {
    open({ published: content() });

    await click('[data-big-card]');
    await wait();

    const [, options] = calls('/api/admin/big-card')[0];
    expect(Object.fromEntries(options.body)).toEqual({ id: ID, on: '1' });
    expect(box().checked).toBe(true);
    expect(saved()).toEqual([]);
  });

  it.each([
    [503, 'not changed'],
    [401, 'Signed out'],
  ])('goes back and says so after a %s', async (status, said) => {
    open();
    fetchMock.mockImplementation(async () => respond(status, { ok: false }));

    await click('[data-big-card]');

    expect(box().checked).toBe(false);
    expect(box().disabled).toBe(false);
    expect(toast()).toContain(said);
  });

  it('goes back when there is no connection', async () => {
    open();
    offline();

    await click('[data-big-card]');

    expect(box().checked).toBe(false);
  });
});

describe('publishing', () => {
  const asked = () => $('[data-publish-confirmed]').dataset;

  it('warns that a new post will take the big card when none is picked', async () => {
    open({ noPick: true });
    title('Ready');

    await click('[data-publish]');

    expect(asked().confirmWarning).toContain('No post is picked');
  });

  it('says that a picked draft will take the big card', async () => {
    open({ noPick: true });
    title('Ready');
    await click('[data-big-card]');

    await click('[data-publish]');

    expect(asked().confirmWarning).toContain('It will be the big card');
  });

  it('says nothing of the big card for a post already published', async () => {
    open({ noPick: true, published: content() });
    title('Ready');

    await click('[data-publish]');

    expect(asked().confirmWarning).toBe('No cover photo');
  });

  it('saves first, then asks, then publishes what was saved', async () => {
    open();
    title('Ready');

    await click('[data-publish]');

    expect(asked().confirm).toBe('Publish this post?');
    expect(asked().confirmWarning).toBe('No cover photo');
    const [, options] = calls('/api/admin/post-publish')[0];
    const { content: meant, ...fields } = Object.fromEntries(options.body);
    expect(fields).toEqual({ id: ID, etag: 's1' });
    // So that asked again, the server can tell whether it is live.
    expect(JSON.parse(meant as string)).toEqual(content({ title: 'Ready' }));
    expect(options.headers).toEqual({ Accept: 'application/json' });
    expect(go).toHaveBeenCalledWith('/admin/content/posts/p1?published=1');
  });

  it('says when the list could not be updated', async () => {
    fetchMock.mockImplementation(async () =>
      respond(200, { ok: true, etag: 'p', indexed: false })
    );
    open();

    await click('[data-publish]');

    expect(go).toHaveBeenCalledWith(
      '/admin/content/posts/p1?published=1&unlisted=1'
    );
  });

  it('does not warn a legal page about a cover', async () => {
    open({ kind: 'page' });

    await click('[data-publish]');

    expect(asked().confirmWarning).toBeUndefined();
    expect(asked().confirmWarnIfEmpty).toBeUndefined();
  });

  it.each([
    ['a title', content({ title: '' }), 'Add a title'],
    [
      'text',
      content({ doc: { type: 'doc', content: [] } }),
      'Write something first',
    ],
  ])('shows %s is missing instead of asking', async (_what, draft, said) => {
    open({ draft });

    await click('[data-publish]');

    expect($('[data-problems]').textContent).toContain(said);
    expect(asked().confirm).toBeUndefined();
    expect(calls('/api/admin/post-publish')).toEqual([]);
  });

  // Otherwise the older draft, which the server does have, would go live.
  it.each([
    ['offline', () => offline()],
    [
      'signed out',
      () =>
        fetchMock.mockImplementation(async () => respond(401, { ok: false })),
    ],
    [
      'refused',
      () =>
        fetchMock.mockImplementation(async () => respond(422, { ok: false })),
    ],
  ])('does not publish when the save was %s', async (_how, fail) => {
    fail();
    open();
    title('Unsaved');

    await click('[data-publish]');

    expect(calls('/api/admin/post-publish')).toEqual([]);
    expect($('[data-notice]').textContent).toContain('Not published');
    expect($<HTMLButtonElement>('[data-publish]').disabled).toBe(false);
  });

  it.each([
    [409, { ok: false, reason: 'conflict' }, '[data-conflict]'],
    [401, { ok: false }, '[data-signed-out]'],
    [422, { ok: false, problems: ['Add a title'] }, '[data-problems]'],
    [503, { ok: false, message: 'Try again.' }, '[data-notice]'],
  ])('shows an answer of %i', async (status, body, shown) => {
    fetchMock.mockImplementation(async () => respond(status, body));
    open();

    await click('[data-publish]');

    expect($(shown).hidden).toBe(false);
    expect(go).not.toHaveBeenCalled();
    expect($<HTMLButtonElement>('[data-publish]').disabled).toBe(false);
  });
});

describe('unsaved text found on the phone', () => {
  const recovered = () => $('[data-recovered]');

  it('is not mentioned when the server already has it', () => {
    copyOnDevice(content());

    open();

    expect(recovered().hidden).toBe(true);
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('can be restored, saving it over what is in the editor', async () => {
    copyOnDevice(content({ title: 'Lost' }));
    open();
    expect($('[data-recovered-text]').textContent).toContain('replaces');

    await click('[data-restore]');
    await wait();

    expect($<HTMLTextAreaElement>('[data-field="title"]').value).toBe('Lost');
    expect(saved().at(-1)!.content.title).toBe('Lost');
    expect(recovered().hidden).toBe(true);
    expect(localStorage.length).toBe(0);
  });

  it('then offers an older copy, saying it is older', async () => {
    copyOnDevice(content({ title: 'Older' }), `${KEY}:earlier`);
    copyOnDevice(content({ title: 'Newer' }));
    open();

    await click('[data-restore]');

    expect(recovered().hidden).toBe(false);
    expect($('[data-recovered-text]').textContent).toContain('older');
  });

  it('can be discarded', async () => {
    copyOnDevice(content({ title: 'Lost' }));
    open();

    await click('[data-discard-recovered]');

    expect(recovered().hidden).toBe(true);
    expect(localStorage.length).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('leaving the editor', () => {
  it('saves before a form action and sends the newest etag', async () => {
    open();
    const form = $<HTMLFormElement>('form');
    const submit = vi.fn();
    form.submit = submit;
    title('Latest');

    form.requestSubmit();
    await wait(0);

    expect(saved()).toHaveLength(1);
    expect(form.querySelector<HTMLInputElement>('[name="etag"]')!.value).toBe(
      's1'
    );
    expect(submit).toHaveBeenCalled();
  });

  it('holds a form action back without a connection', async () => {
    offline();
    open();
    const form = $<HTMLFormElement>('form');
    const submit = vi.fn();
    form.submit = submit;
    title('Latest');

    form.requestSubmit();
    await wait(0);

    expect(submit).not.toHaveBeenCalled();
    expect($('[data-notice]').textContent).toContain('No connection');
  });

  it('previews what was saved, in a tab of its own', async () => {
    open();
    title('Latest');

    await click('[data-preview]');

    expect(saved()).toHaveLength(1);
    expect(tab.location.replace).toHaveBeenCalledWith(
      '/admin/content/posts/preview/p1'
    );
    expect(go).not.toHaveBeenCalled();
  });

  it('opens the preview tab during the tap, before the save', async () => {
    open();
    title('Latest');

    $('[data-preview]').click();

    // Browsers refuse a new tab once the tap is over.
    expect(openTab).toHaveBeenCalled();
    expect(tab.location.replace).not.toHaveBeenCalled();
    await wait(0);
  });

  it('previews here when the browser refuses a new tab', async () => {
    openTab.mockReturnValueOnce(null as unknown as Window);
    open();

    await click('[data-preview]');

    expect(go).toHaveBeenCalledWith('/admin/content/posts/preview/p1');
  });

  it('does not preview an older draft', async () => {
    offline();
    open();
    title('Latest');

    await click('[data-preview]');

    expect(tab.location.replace).not.toHaveBeenCalled();
    expect(tab.close).toHaveBeenCalled();
    expect(go).not.toHaveBeenCalled();
    expect($('[data-notice]').textContent).toContain('No connection');
  });

  it('saves before going back to the list', async () => {
    open();
    title('Latest');

    await click('[data-back]');

    expect(saved()).toHaveLength(1);
    expect(go).toHaveBeenCalledWith('/admin/content/posts');
  });

  it('does not wait long for a save that hangs', async () => {
    fetchMock.mockImplementation(() => new Promise(() => {}));
    open();
    title('Latest');

    await click('[data-back]');
    await wait(3000);

    expect(go).toHaveBeenCalledWith('/admin/content/posts');
  });
});

describe('the success panel', () => {
  const panel = `
    <div data-published data-post-url="/news/a-post">
      <button type="button" data-share>Share</button>
      <button type="button" data-copy-link>Copy link</button>
    </div>`;

  it('copies the full address', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    document.body.innerHTML = panel;
    stop = init({ go, reload });
    expect($('[data-share]').hidden).toBe(true);

    await click('[data-copy-link]');

    expect(writeText).toHaveBeenCalledWith(
      `${window.location.origin}/news/a-post`
    );
    expect($('[data-copy-link]').textContent).toBe('Copied');
  });

  it('closes', async () => {
    document.body.innerHTML = panel.replace(
      '<button type="button" data-share>',
      '<button type="button" data-published-close>×</button><button type="button" data-share>'
    );
    stop = init({ go, reload });

    await click('[data-published-close]');

    expect(document.querySelector('[data-published]')).toBeNull();
  });

  it('shares where the phone can', async () => {
    const share = vi.fn().mockRejectedValue(new Error('closed'));
    vi.stubGlobal('navigator', { share });
    document.body.innerHTML = panel;
    stop = init({ go, reload });

    await click('[data-share]');

    expect(share).toHaveBeenCalledWith({
      url: `${window.location.origin}/news/a-post`,
    });
  });
});

const COPY = 'Copy my text';
const STAMP = Date.parse('2026-03-03T20:10:00Z'); // 2:10 PM at the shop.

/** A publish whose answers the test hands out in order. */
function publishAnswers(...answers: (() => Promise<Response>)[]) {
  fetchMock.mockImplementation((url: string) =>
    url === '/api/admin/post-publish'
      ? (answers.length > 1 ? answers.shift()! : answers[0])()
      : Promise.resolve(server(url))
  );
}
const lost = () => Promise.reject(new TypeError('connection lost'));
const done = async () => respond(200, { ok: true, etag: 'p', indexed: true });
const publishes = () =>
  calls('/api/admin/post-publish').map(([, options]) =>
    Object.fromEntries(options.body as FormData)
  );
const notice = () =>
  $('[data-notice]').hidden ? '' : $('[data-notice]').textContent;
const label = () => $('[data-publish]').textContent;
const status = () => $('[data-post-status]').textContent;

describe('a publish whose answer is lost', () => {
  it('is asked once more, the same way, and is then done', async () => {
    publishAnswers(lost, done);
    open();

    await click('[data-publish]');
    await wait(2000);

    expect(publishes()).toHaveLength(2);
    expect(publishes()[1]).toEqual(publishes()[0]);
    expect(go).toHaveBeenCalledWith('/admin/content/posts/p1?published=1');
    expect($('[data-conflict]').hidden).toBe(true);
  });

  it('takes a gateway’s error page for no answer', async () => {
    publishAnswers(
      async () => new Response('<html>Bad gateway</html>', { status: 502 }),
      done
    );
    open();

    await click('[data-publish]');
    await wait(2000);

    expect(publishes()).toHaveLength(2);
    expect(go).toHaveBeenCalled();
  });

  it('says it may be live, and nothing about another device', async () => {
    publishAnswers(lost);
    open();

    await click('[data-publish]');
    await wait(2000);

    expect(publishes()).toHaveLength(2);
    expect(notice()).toContain('may or may not be published');
    expect(notice()).toContain('Press Publish again');
    expect($('[data-conflict]').hidden).toBe(true);
    expect($<HTMLButtonElement>('[data-publish]').disabled).toBe(false);
    expect(label()).toBe('Publish');
  });

  it('shows that it is publishing, and gives the request a time limit', async () => {
    publishAnswers(() => new Promise<Response>(() => {}));
    open();

    await click('[data-publish]');

    expect(label()).toBe('Publishing…');
    const [, options] = calls('/api/admin/post-publish')[0];
    expect(options.signal).toBeInstanceOf(AbortSignal);
  });

  it('tells of another device when asked again and refused', async () => {
    publishAnswers(lost, async () =>
      respond(409, { ok: false, reason: 'conflict' })
    );
    open();

    await click('[data-publish]');
    await wait(2000);

    expect($('[data-conflict]').hidden).toBe(false);
  });

  // A save of it would move the etag, and the publish would be refused as
  // "changed on another device".
  it('holds what is typed meanwhile until it is answered', async () => {
    let answer!: (response: Response) => void;
    publishAnswers(
      () => new Promise<Response>((resolve) => (answer = resolve))
    );
    open();
    await click('[data-publish]');

    title('Typed meanwhile');
    await wait(10_000);
    expect(saved()).toEqual([]);

    answer(await done());
    await wait(0);

    expect(saved().map((body) => body.content.title)).toEqual([
      'Typed meanwhile',
    ]);
    expect(go).toHaveBeenCalled();
  });

  it('learns from the next save that it is live, and says so', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/admin/post-publish') throw new TypeError('lost');
      return respond(200, { ok: true, etag: 's1', published: true });
    });
    open();
    expect(status()).toBe('Draft');
    await click('[data-publish]');
    await wait(2000);

    title('Typed after');
    await wait();

    expect(saved()).toHaveLength(1);
    expect(status()).toBe('Published · unpublished changes');
    expect(label()).toBe('Publish changes');
    expect($('[data-conflict]').hidden).toBe(true);
  });
});

describe('whether the post is on the site', () => {
  it('says Draft for one never published', () => {
    open();

    expect(status()).toBe('Draft');
  });

  it('says whether there are changes that are not on the site', async () => {
    open({ published: content() });
    expect(status()).toBe('Published');

    title('Changed');
    expect(status()).toBe('Published · unpublished changes');

    title('A post');
    expect(status()).toBe('Published');
  });

  const publishButton = () => $<HTMLButtonElement>('[data-publish]');
  const preview = () => $<HTMLAnchorElement>('a[data-preview]');

  it('offers Publish only when there is something to publish', () => {
    open({ published: content() });
    expect(publishButton().disabled).toBe(true);

    title('Changed');
    expect(publishButton().disabled).toBe(false);

    title('A post');
    expect(publishButton().disabled).toBe(true);
  });

  it('keeps Publish off until a new draft has something in it', () => {
    open({
      draft: content({ title: '', doc: { type: 'doc', content: [] } }),
    });
    expect(publishButton().disabled).toBe(true);

    title('Named');
    expect(publishButton().disabled).toBe(false);
  });

  it('links to the page on the site until there are changes to preview', async () => {
    document.body.innerHTML = PAGE;
    const root = document.querySelector<HTMLElement>('[data-post-editor]')!;
    root.dataset.post = JSON.stringify({
      id: ID,
      etag: 'e1',
      kind: 'post',
      content: content(),
      published: content(),
    });
    root.querySelector<HTMLTextAreaElement>('[data-field="title"]')!.value =
      'A post';
    preview().dataset.view = '/news/a-post';
    stop = init({ go, reload, openTab });

    expect(preview().textContent).toBe('View on site');
    expect(preview().getAttribute('href')).toBe('/news/a-post');
    // happy-dom would otherwise go and fetch the page.
    preview().addEventListener('click', (event) => event.preventDefault());
    await click('a[data-preview]');
    expect(openTab).not.toHaveBeenCalled();

    title('Changed');
    expect(preview().textContent).toBe('Preview');
    expect(preview().getAttribute('href')).toBe(
      '/admin/content/posts/preview/p1'
    );
    expect(preview().hasAttribute('target')).toBe(false);
  });

  it('can publish again when the list was not updated', () => {
    document.body.innerHTML = PAGE;
    const root = document.querySelector<HTMLElement>('[data-post-editor]')!;
    root.dataset.post = JSON.stringify({
      id: ID,
      etag: 'e1',
      kind: 'post',
      content: content(),
      published: content(),
      unlisted: true,
    });
    root.querySelector<HTMLTextAreaElement>('[data-field="title"]')!.value =
      'A post';
    stop = init({ go, reload, openTab });

    expect(publishButton().disabled).toBe(false);
  });

  it('says so for a draft already ahead when opened', () => {
    open({ draft: content({ title: 'Ahead' }), published: content() });

    expect(status()).toBe('Published · unpublished changes');
  });
});

describe('a save the server will not take', () => {
  it('says what the server said was wrong', async () => {
    fetchMock.mockImplementation(async () =>
      respond(422, { ok: false, message: 'Invalid summary' })
    );
    open();

    title('Too much');
    await wait();

    expect(state()).toBe(
      'Could not save. Invalid summary. Kept on this phone.'
    );
  });
});

describe('how old the unsaved text is', () => {
  let stopConfirm: () => void;
  const ask = vi.fn<(message: string) => boolean>();
  beforeEach(() => {
    ask.mockReset();
    stopConfirm = initConfirm();
    vi.stubGlobal('confirm', ask);
  });
  afterEach(() => stopConfirm());

  const stored = (base: string) =>
    localStorage.setItem(
      KEY,
      JSON.stringify({
        content: content({ title: 'From the phone' }),
        at: STAMP,
        base,
      })
    );
  const said = () => $('[data-recovered-text]').textContent;
  const titleNow = () => $<HTMLTextAreaElement>('[data-field="title"]').value;

  it('is said, and restoring asks nothing over the draft it was typed on', async () => {
    stored('e1');
    open();

    expect(said()).toContain('from Mar 3, 2:10 PM');
    expect(said()).not.toContain('saved separately');
    expect($('[data-keep-recovered]').hidden).toBe(true);
    await click('[data-restore]');

    expect(ask).not.toHaveBeenCalled();
    expect(titleNow()).toBe('From the phone');
  });

  // The copy is often the newest text: sent "One", typed "Two", page dropped.
  it('asks before replacing a draft saved separately, naming neither as newer', async () => {
    stored('e0');
    open({ draft: content({ title: 'From the laptop' }) });

    expect(said()).toContain('from Mar 3, 2:10 PM');
    expect(said()).toContain('saved separately');
    expect(said()).toContain('check which one you want');
    expect(said()).toContain('replaces the draft in the editor');
    expect(said()).not.toMatch(/newer|changed since/);

    ask.mockReturnValueOnce(false);
    await click('[data-restore]');
    expect(ask.mock.calls[0][0]).toContain('Replace the draft in the editor');
    expect(ask.mock.calls[0][0]).toContain('from Mar 3, 2:10 PM');
    expect(ask.mock.calls[0][0]).toContain('saved separately');
    expect(ask.mock.calls[0][0]).not.toContain('newer');
    expect(titleNow()).toBe('From the laptop');
    expect(localStorage.getItem(KEY)).not.toBeNull();

    ask.mockReturnValueOnce(true);
    await click('[data-restore]');
    expect(titleNow()).toBe('From the phone');
  });

  it('asks once this visit has saved over the draft too', async () => {
    stored('e1');
    open();

    title('Typed just now');
    await wait();

    expect(said()).toContain('saved separately');
    expect($('[data-restore]').dataset.confirm).toBeDefined();
  });

  it('can be kept as a new draft, leaving the newer one alone', async () => {
    stored('e0');
    open({ draft: content({ title: 'From the laptop' }) });
    const keep = $('[data-keep-recovered]');
    expect(keep.hidden).toBe(false);
    expect(keep.textContent).toBe('Keep it as a new draft');

    await click('[data-keep-recovered]');

    const [, options] = calls('/api/admin/post-create')[0];
    expect(JSON.parse(options.body).content.title).toBe('From the phone');
    expect(titleNow()).toBe('From the laptop');
    expect($('[data-recovered]').hidden).toBe(true);
    expect(localStorage.getItem(KEY)).toBeNull();
    expect(notice()).toContain('new draft in Posts');
  });

  it('stays on the phone when the new draft could not be made', async () => {
    stored('e0');
    open({ draft: content({ title: 'From the laptop' }) });
    offline();

    await click('[data-keep-recovered]');

    expect(notice()).toBe('No connection. Try again.');
    expect(localStorage.getItem(KEY)).not.toBeNull();
    expect($('[data-recovered]').hidden).toBe(false);
  });

  it('is copied instead for a policy page, which has no drafts to add', async () => {
    const writeText = vi
      .spyOn(navigator.clipboard, 'writeText')
      .mockResolvedValue(undefined);
    stored('e0');
    open({ kind: 'page', draft: content({ title: 'From the laptop' }) });
    expect($('[data-keep-recovered]').textContent).toBe('Copy that text');

    await click('[data-keep-recovered]');

    expect(writeText).toHaveBeenCalledWith('From the phone\n\nBody');
    expect(calls('/api/admin/post-create')).toEqual([]);
    expect(localStorage.getItem(KEY)).not.toBeNull();
  });
});

describe('a policy page changed somewhere else', () => {
  let writeText: MockInstance<Clipboard['writeText']>;
  beforeEach(() => {
    writeText = vi
      .spyOn(navigator.clipboard, 'writeText')
      .mockResolvedValue(undefined);
    fetchMock.mockImplementation(async () =>
      respond(409, { ok: false, reason: 'conflict' })
    );
  });

  it('offers to copy the text, not to make a news post of it', async () => {
    open({ kind: 'page' });
    title('Returns');
    await wait();

    expect($('[data-keep-copy]').hidden).toBe(true);
    expect($('[data-copy-text]').hidden).toBe(false);
    expect($('[data-conflict-text]').textContent).toContain('offered back');

    await click('[data-copy-text]');

    expect(writeText).toHaveBeenCalledWith('Returns\n\nBody');
    expect($('[data-copy-text]').textContent).toBe('Copied');
    expect(calls('/api/admin/post-create')).toEqual([]);
  });

  it('says to copy it when the phone could not keep it', async () => {
    fullStorage();
    open({ kind: 'page' });
    title('Returns');
    await wait();

    expect($('[data-conflict-text]').textContent).toContain(
      `${COPY}, or it is lost`
    );
    await click('[data-back]');
    expect(notice()).toContain(`${COPY} first`);
  });

  it('says to select it when it cannot be copied', async () => {
    writeText.mockRejectedValue(new Error('not allowed'));
    open({ kind: 'page' });
    title('Returns');
    await wait();

    await click('[data-copy-text]');

    expect(notice()).toContain('Could not copy');
  });

  it('is not offered for a post', async () => {
    open();
    title('Mine');
    await wait();

    expect($('[data-keep-copy]').hidden).toBe(false);
    expect($('[data-copy-text]').hidden).toBe(true);
  });
});

describe('a tag still in its box', () => {
  const leaveInBox = (value: string) => {
    $<HTMLInputElement>('[data-tag-input]').value = value;
  };

  it('goes out with the publish', async () => {
    open();
    leaveInBox('summer sale');

    await click('[data-publish]');

    expect(saved().at(-1)!.content.tags).toEqual([
      { name: 'Summer Sale', slug: 'summer' },
    ]);
    expect(publishes()).toHaveLength(1);
  });

  it.each(['[data-preview]', '[data-back]'])(
    'is kept on leaving by %s',
    async (link) => {
      open();
      leaveInBox('decks');

      await click(link);

      expect(saved().at(-1)!.content.tags).toEqual([
        { name: 'decks', slug: 'decks' },
      ]);
      expect(
        link === '[data-preview]' ? tab.location.replace : go
      ).toHaveBeenCalled();
    }
  );

  it('that cannot be a tag is said so, and holds the publish once', async () => {
    open();
    leaveInBox('!!!');

    await click('[data-publish]');

    expect(notice()).toContain('Not published.');
    expect(notice()).toContain('“!!!”');
    expect(publishes()).toEqual([]);

    await click('[data-publish]');
    expect(publishes()).toHaveLength(1);
  });

  it('typed with no letter or number is said so', () => {
    open();

    type('[data-tag-input]', '!!!, decks', 'change');

    expect(notice()).toBe(
      '“!!!” was not added: a tag needs a letter or a number.'
    );
    expect($('[data-tag-list]').textContent).toContain('decks');
  });

  it('past the fiftieth is said so', () => {
    const tags = Array.from({ length: 50 }, (_, i) => ({
      name: `t${i}`,
      slug: `t${i}`,
    }));
    open({ draft: content({ tags }) });

    type('[data-tag-input]', 'one more', 'change');

    expect(notice()).toBe('“one more” was not added: a post can have 50 tags.');
  });
});
