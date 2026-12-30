// @vitest-environment happy-dom
/**
 * "+ Event": the form, the card it leaves in the post, and that nothing typed
 * or picked in it is lost by saving, closing or publishing.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Block, EventAttrs, PostContent } from '@/lib/posts/types';
import { init as initConfirm } from '@/scripts/adminConfirm';
import { init } from '../index';

const ID = 'p1';
const MARK = `post-uploads:${ID}`;
const A = 'a'.repeat(32);
const B = 'b'.repeat(32);
const SHOP = 'El Camino Skate Shop';

const paragraph = (text: string): Block => ({
  type: 'paragraph',
  content: [{ type: 'text', text }],
});
const attrs = (over: Partial<EventAttrs> = {}): EventAttrs => ({
  name: 'Art night',
  date: '2999-01-09',
  start: '',
  end: '',
  location: SHOP,
  description: '',
  url: '',
  registrationRequired: false,
  photo: null,
  ...over,
});
const content = (...blocks: Block[]): PostContent => ({
  title: 'A post',
  doc: {
    type: 'doc',
    content: blocks.length ? blocks : [paragraph('Body')],
  },
  section: 'shop-news',
  event: false,
  featured: false,
  tags: [],
  summary: '',
  cover: null,
});
const withEvent = (over: Partial<EventAttrs> = {}) =>
  content(paragraph('Body'), { type: 'event', attrs: attrs(over) });

/** The parts of the editor page the script uses. */
const PAGE = `
  <div data-post-editor>
    <a data-back href="/admin/content/posts">Posts</a>
    <p data-save-state></p>
    <a data-signed-out hidden href="/admin/login">Sign in</a>
    <button type="button" data-publish>Publish</button>
    <button type="button" data-publish-confirmed hidden></button>
    <p data-notice hidden></p>
    <ul data-problems hidden></ul>
    <div data-conflict hidden>
      <p data-conflict-text></p>
      <button type="button" data-open-newer></button>
      <button type="button" data-keep-copy></button>
    </div>
    <div data-recovered hidden>
      <p data-recovered-text></p>
      <button type="button" data-restore></button>
      <button type="button" data-discard-recovered></button>
    </div>
    <div data-event-kept hidden>
      <p data-event-kept-text></p>
      <button type="button" data-event-kept-open></button>
      <button type="button" data-event-kept-drop
        data-confirm="Throw away the event you had not saved?"></button>
    </div>
    <textarea data-field="title"></textarea>
    <div data-editor></div>
    <input type="checkbox" data-field="event" />
    <div data-toolbar>
      <button type="button" data-command="photo">+ Photo</button>
      <button type="button" data-command="event">+ Event</button>
      <input type="file" data-photo-file hidden />
    </div>
    <dialog data-event-form>
      <form data-event-sheet novalidate>
        <p data-event-restored hidden></p>
        <button type="button" data-event-cancel>Cancel</button>
        <h2 data-event-heading></h2>
        <button type="submit" data-event-save>Save</button>
        <p data-event-error role="alert" hidden></p>
        <input name="name" />
        <input type="date" name="date" />
        <input type="time" name="start" />
        <input type="time" name="end" />
        <div data-event-times hidden>
          <p data-event-times-text></p>
          <button type="button" data-event-times-fix hidden></button>
        </div>
        <input name="location" />
        <textarea name="description"></textarea>
        <input name="url" />
        <input type="checkbox" name="registrationRequired" />
        <div data-event-photo>
          <img data-event-photo-image hidden />
          <p data-event-photo-status hidden></p>
          <a data-event-photo-sign-in href="/admin/login" target="_blank" hidden>Sign in</a>
          <button type="button" data-event-photo-retry hidden>Try again</button>
          <button type="button" data-event-photo-pick></button>
          <button type="button" data-event-photo-remove hidden></button>
          <input type="file" data-event-photo-file hidden />
        </div>
      </form>
    </dialog>
  </div>`;

/** An upload the test answers. */
class Sent {
  static all: Sent[] = [];
  status = 0;
  responseText = '';
  timeout = 0;
  upload: { onprogress: ((event: unknown) => void) | null } = {
    onprogress: null,
  };
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;
  ontimeout: (() => void) | null = null;
  aborted = false;
  open() {}
  setRequestHeader() {}
  send() {
    Sent.all.push(this);
  }
  abort() {
    this.aborted = true;
    this.onabort?.();
  }
  respond(status: number, body: unknown) {
    this.status = status;
    this.responseText = JSON.stringify(body);
    this.onload!();
  }
}

const respond = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status });
const server = async (url: string) =>
  url === '/api/admin/post-save'
    ? respond(200, { ok: true, etag: 'e2' })
    : respond(200, { ok: true, etag: 'p' });

const fetchMock = vi.fn();
const go = vi.fn();
const ask = vi.fn<(message: string) => boolean>();
let stop: (() => void) | undefined;
let stopConfirm: () => void;

function open(draft = content()) {
  document.body.innerHTML = PAGE;
  const root = document.querySelector<HTMLElement>('[data-post-editor]')!;
  root.dataset.post = JSON.stringify({
    id: ID,
    etag: 'e1',
    kind: 'post',
    content: draft,
  });
  root.querySelector<HTMLTextAreaElement>('[data-field="title"]')!.value =
    draft.title;
  stop = init({ go, reload: vi.fn() });
}

const $ = <T extends HTMLElement = HTMLElement>(selector: string) =>
  document.querySelector<T>(selector)!;
const wait = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
const click = async (selector: string) => {
  $(selector).click();
  await wait();
};
const dialog = () => $<HTMLDialogElement>('dialog[data-event-form]');
const field = (name: string) =>
  $<HTMLInputElement>(`[data-event-form] [name="${name}"]`);
function fill(values: Record<string, string>) {
  for (const [name, value] of Object.entries(values)) {
    field(name).value = value;
    field(name).dispatchEvent(new Event('input', { bubbles: true }));
  }
}
const add = () => click('[data-command="event"]');
const save = () => click('[data-event-save]');
const cancel = () => click('[data-event-cancel]');
const error = () =>
  $('[data-event-error]').hidden ? '' : $('[data-event-error]').textContent;
const notice = () =>
  $('[data-notice]').hidden ? '' : $('[data-notice]').textContent;
const card = () => $('[data-editor] [data-event]');
const cards = () => document.querySelectorAll('[data-editor] [data-event]');
const press = async (words: string) => {
  const button = [...card().querySelectorAll('button')].find(
    (one) => one.textContent === words
  );
  expect(button, words).toBeDefined();
  button!.click();
  await wait();
};
async function pick(selector: string, name = 'a.jpg') {
  const input = $<HTMLInputElement>(selector);
  const file = new File(['x'], name, { type: 'image/jpeg' });
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  input.dispatchEvent(new Event('change', { bubbles: true }));
  await wait();
}
const pickPhoto = () => pick('[data-event-photo-file]');
async function arrive(mediaId: string) {
  Sent.all.at(-1)!.respond(200, { ok: true, mediaId });
  await wait();
}
const calls = (url: string) =>
  fetchMock.mock.calls.filter(([called]) => called === url);
async function saved(): Promise<PostContent> {
  await wait(1500);
  return JSON.parse(calls('/api/admin/post-save').at(-1)![1].body).content;
}
const events = async () =>
  (await saved()).doc.content.filter((block) => block.type === 'event');
const guarded = () => {
  const leaving = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(leaving);
  return leaving.defaultPrevented;
};

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  Sent.all = [];
  go.mockReset();
  ask.mockReset();
  fetchMock.mockReset();
  fetchMock.mockImplementation(server);
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('confirm', ask);
  vi.stubGlobal('XMLHttpRequest', Sent);
  vi.stubGlobal('createImageBitmap', async () => ({
    width: 40,
    height: 30,
    close: () => {},
  }));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    fillRect: () => {},
    drawImage: () => {},
  } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(
    (done, type) => done(new Blob(['x'], { type }))
  );
  stopConfirm = initConfirm();
});

afterEach(() => {
  stop?.();
  stopConfirm();
  document.body.innerHTML = '';
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('adding an event', () => {
  it('starts with the shop as the place, and nothing else', async () => {
    open();

    await add();

    expect(dialog().open).toBe(true);
    expect($('[data-event-heading]').textContent).toBe('Add an event');
    expect(field('location').value).toBe(SHOP);
    for (const name of ['name', 'date', 'start', 'end', 'description', 'url']) {
      expect(field(name).value, name).toBe('');
    }
    expect(field('registrationRequired').checked).toBe(false);
    expect(document.activeElement).toBe(field('name'));
  });

  it('puts a card in the post and ticks the Event box', async () => {
    open();
    await add();
    fill({
      name: '  Art night ',
      date: '2999-01-09',
      start: '14:00',
      end: '18:00',
      description: 'Paint a deck.\nBring a friend.',
      url: 'example.com/signup',
    });
    field('registrationRequired').checked = true;

    await save();

    expect(dialog().open).toBe(false);
    expect(card().textContent).toContain('Art night');
    expect(card().textContent).toContain(
      'Wednesday, January 9, 2999 · 2:00 PM – 6:00 PM'
    );
    expect(card().textContent).toContain(SHOP);
    expect($<HTMLInputElement>('[data-field="event"]').checked).toBe(true);
    const sent = await saved();
    expect(sent.event).toBe(true);
    expect(await events()).toEqual([
      {
        type: 'event',
        attrs: attrs({
          start: '14:00',
          end: '18:00',
          description: 'Paint a deck.\nBring a friend.',
          url: 'https://example.com/signup',
          registrationRequired: true,
        }),
      },
    ]);
  });

  it.each<[string, Record<string, string>, string]>([
    ['no name', { date: '2999-01-09' }, 'Add the name of the event.'],
    ['no date', { name: 'Art' }, 'Pick a date.'],
    [
      'an end without a start',
      { name: 'Art', date: '2999-01-09', end: '18:00' },
      'Add a start time, or clear the end time.',
    ],
    [
      'a link that is no web address',
      { name: 'Art', date: '2999-01-09', url: 'javascript:alert(1)' },
      'That sign-up link will not work. Use a web address or an email address.',
    ],
    [
      'a description too long to keep',
      { name: 'Art', date: '2999-01-09', description: 'x'.repeat(1001) },
      'The description is too long. Use 1000 characters or fewer.',
    ],
    [
      'a name too long to keep',
      { name: 'x'.repeat(201), date: '2999-01-09' },
      'The name is too long. Use 200 characters or fewer.',
    ],
  ])('stays open, keeping what was typed, with %s', async (_, values, why) => {
    open();
    await add();
    fill(values);

    await save();

    expect(dialog().open).toBe(true);
    expect(error()).toBe(why);
    for (const [name, value] of Object.entries(values)) {
      expect(field(name).value).toBe(value);
    }
    expect(cards()).toHaveLength(0);
  });

  // The browser gives '' for a half-typed time, which would drop it.
  it('does not drop a time that is half typed', async () => {
    open();
    await add();
    fill({ name: 'Art', date: '2999-01-09' });
    Object.defineProperty(field('start'), 'validity', {
      value: { badInput: true },
      configurable: true,
    });

    await save();

    expect(error()).toBe('Finish the time, or clear it.');
    expect(dialog().open).toBe(true);
  });

  it('says the times back and puts a mixed-up PM right', async () => {
    open();
    await add();

    fill({ start: '11:00', end: '03:00' });
    const fix = dialog().querySelector<HTMLButtonElement>(
      '[data-event-times-fix]'
    )!;
    const text = () =>
      dialog().querySelector('[data-event-times-text]')!.textContent;
    expect(text()).toContain('16 hrs. Check AM and PM.');
    fix.click();

    expect(field('end').value).toBe('15:00');
    expect(text()).toBe('11:00 AM to 3:00 PM · 4 hrs');
    expect(fix.hidden).toBe(true);
  });

  it('is empty again for the next one', async () => {
    open();
    await add();
    fill({ name: 'First', date: '2999-01-09', location: 'Boyd Park' });
    await save();

    await add();

    expect(field('name').value).toBe('');
    expect(field('location').value).toBe(SHOP);
    expect(error()).toBe('');
  });
});

describe('the card', () => {
  it('opens the form with what it holds, and takes the changes', async () => {
    open(
      withEvent({
        start: '14:00',
        url: 'https://example.com/a',
        registrationRequired: true,
        photo: { mediaId: A, width: 40, height: 30 },
      })
    );

    await press('Change');

    expect($('[data-event-heading]').textContent).toBe('Change event');
    expect(field('name').value).toBe('Art night');
    expect(field('start').value).toBe('14:00');
    expect(field('url').value).toBe('https://example.com/a');
    expect(field('registrationRequired').checked).toBe(true);
    expect($('[data-event-photo-image]').getAttribute('src')).toBe(
      `/media/${A}`
    );

    fill({ location: 'Boyd Park' });
    await save();

    expect(cards()).toHaveLength(1);
    expect(card().textContent).toContain('Boyd Park');
    expect(await events()).toEqual([
      {
        type: 'event',
        attrs: attrs({
          start: '14:00',
          url: 'https://example.com/a',
          registrationRequired: true,
          photo: { mediaId: A, width: 40, height: 30 },
          location: 'Boyd Park',
        }),
      },
    ]);
    // Changing one is not adding one.
    expect((await saved()).event).toBe(false);
  });

  it('asks before it is removed', async () => {
    open(withEvent());

    ask.mockReturnValueOnce(false);
    await press('Remove');
    expect(cards()).toHaveLength(1);

    ask.mockReturnValueOnce(true);
    await press('Remove');
    expect(cards()).toHaveLength(0);
    expect(await events()).toEqual([]);
  });

  it('says when its day has passed', async () => {
    open(withEvent({ date: '2000-01-01' }));

    expect(card().textContent).toContain('This event has passed');
  });
});

describe('closing the form', () => {
  it('asks nothing when nothing was typed', async () => {
    open(withEvent());

    await press('Change');
    await cancel();
    await add();
    await cancel();

    expect(ask).not.toHaveBeenCalled();
    expect(dialog().open).toBe(false);
    expect(cards()).toHaveLength(1);
  });

  it('asks before throwing away what was typed', async () => {
    open();
    await add();
    fill({ name: 'Art' });

    ask.mockReturnValueOnce(false);
    await cancel();
    expect(dialog().open).toBe(true);
    expect(field('name').value).toBe('Art');
    expect(guarded()).toBe(true);

    ask.mockReturnValueOnce(true);
    await cancel();
    expect(dialog().open).toBe(false);
    expect(guarded()).toBe(false);
    expect(cards()).toHaveLength(0);
  });

  it('asks the same of Escape and the back button', async () => {
    open();
    await add();
    fill({ name: 'Art' });
    ask.mockReturnValueOnce(false);
    const escape = new Event('cancel', { cancelable: true });

    dialog().dispatchEvent(escape);
    await wait();

    expect(escape.defaultPrevented).toBe(true);
    expect(ask).toHaveBeenCalled();
    expect(dialog().open).toBe(true);
  });

  // A file input says `cancel` too when its picker is dismissed, and it
  // bubbles to the dialog.
  it.each<[string, Record<string, string>]>([
    ['nothing typed', {}],
    ['a name typed', { name: 'Art', date: '2999-01-09' }],
  ])('stays when the photo picker is dismissed, %s', async (_, values) => {
    open();
    await add();
    fill(values);

    $('[data-event-photo-file]').dispatchEvent(
      new Event('cancel', { bubbles: true })
    );
    await wait();

    expect(ask).not.toHaveBeenCalled();
    expect(dialog().open).toBe(true);
    expect(field('name').value).toBe(values.name ?? '');
  });

  // A browser may close it over a refusal (a second Escape).
  it('comes back if the browser closes it with words in it', async () => {
    open();
    await add();
    fill({ name: 'Art' });

    dialog().close();
    dialog().dispatchEvent(new Event('close'));
    await wait();

    expect(dialog().open).toBe(true);
    expect(field('name').value).toBe('Art');
  });
});

describe('a photo in the form', () => {
  it('is kept with the event once it has arrived', async () => {
    open();
    await add();
    fill({ name: 'Art night', date: '2999-01-09' });
    await pickPhoto();

    await save();
    expect(dialog().open).toBe(true);
    expect(error()).toBe(
      'The photo is still uploading. Wait for it, or cancel it.'
    );
    expect(localStorage.getItem(MARK)).toBe('1');
    expect(guarded()).toBe(true);

    await arrive(A);
    expect(error()).toBe('');
    expect(localStorage.getItem(MARK)).toBeNull();
    await save();

    expect(await events()).toEqual([
      {
        type: 'event',
        attrs: attrs({ photo: { mediaId: A, width: 40, height: 30 } }),
      },
    ]);
    expect(card().querySelector('img')!.getAttribute('src')).toBe(
      `/media/${A}`
    );
  });

  it('does not say to try again a photo that cannot be read', async () => {
    vi.stubGlobal('createImageBitmap', async () => {
      throw new Error('decode failed');
    });
    open();
    await add();
    fill({ name: 'Art night', date: '2999-01-09' });
    await pickPhoto();

    await save();

    expect($('[data-event-photo-retry]').hidden).toBe(true);
    expect(error()).toBe(
      'That photo could not be read. Cancel it, or pick another.'
    );
  });

  it('is not dropped by saving while it has failed', async () => {
    open();
    await add();
    fill({ name: 'Art night', date: '2999-01-09' });
    await pickPhoto();
    await save();

    Sent.all[0].onerror!();
    await wait();
    // No longer "still uploading".
    expect(error()).toBe('The photo did not upload. Try again or cancel it.');
    await save();

    expect(dialog().open).toBe(true);
    expect(error()).toBe('The photo did not upload. Try again or cancel it.');
    await click('[data-event-photo-retry]');
    await arrive(A);
    await save();
    expect(dialog().open).toBe(false);
  });

  it('keeps the old one while another is on its way', async () => {
    open(withEvent({ photo: { mediaId: A, width: 40, height: 30 } }));
    await press('Change');
    await pickPhoto();

    await save();
    expect(dialog().open).toBe(true);
    await click('[data-event-photo-remove]');
    expect(Sent.all[0].aborted).toBe(true);
    await save();

    expect(dialog().open).toBe(false);
    expect(card().querySelector('img')!.getAttribute('src')).toBe(
      `/media/${A}`
    );
  });

  it('can be taken off', async () => {
    open(withEvent({ photo: { mediaId: A, width: 40, height: 30 } }));
    await press('Change');

    await click('[data-event-photo-remove]');
    await save();

    expect(await events()).toEqual([{ type: 'event', attrs: attrs() }]);
  });

  it('is called off with the form, and does not turn up in the next', async () => {
    open();
    await add();
    await pickPhoto();
    ask.mockReturnValueOnce(true);

    await cancel();
    expect(Sent.all[0].aborted).toBe(true);
    expect(guarded()).toBe(false);
    expect(localStorage.getItem(MARK)).toBeNull();

    await add();
    expect($('[data-event-photo-status]').hidden).toBe(true);
    expect($('[data-event-photo-image]').hidden).toBe(true);
    await pickPhoto();
    await arrive(B);
    fill({ name: 'Art night', date: '2999-01-09' });
    await save();
    expect(await events()).toEqual([
      {
        type: 'event',
        attrs: attrs({ photo: { mediaId: B, width: 40, height: 30 } }),
      },
    ]);
  });

  // The form's own "Save" must not be held by a photo still going into the text.
  it('saves while a photo in the text is uploading', async () => {
    open();
    await pick('[data-photo-file]');
    await add();
    fill({ name: 'Art night', date: '2999-01-09' });

    await save();

    expect(dialog().open).toBe(false);
    expect(cards()).toHaveLength(1);
  });
});

describe('publishing', () => {
  it('waits for the form to be saved or cancelled', async () => {
    let answer!: (response: Response) => void;
    fetchMock.mockImplementation(
      () => new Promise<Response>((resolve) => (answer = resolve))
    );
    open();
    $<HTMLTextAreaElement>('[data-field="title"]').value = 'New';
    $('[data-field="title"]').dispatchEvent(new Event('input'));
    // Publish waits for the save, and the form is opened meanwhile.
    await click('[data-publish]');
    await add();
    fill({ name: 'Art' });

    answer(respond(200, { ok: true, etag: 'e2' }));
    await wait();

    expect(notice()).toBe('Not published. Save or cancel the event first.');
    expect($('[data-publish-confirmed]').dataset.confirm).toBeUndefined();
    expect(calls('/api/admin/post-publish')).toHaveLength(0);

    ask.mockReturnValueOnce(true);
    await cancel();
    expect(notice()).toBe('');
  });

  it('takes no event, new or changed, while the publish is on its way', async () => {
    fetchMock.mockImplementation((url: string) =>
      url === '/api/admin/post-publish'
        ? new Promise<Response>(() => {})
        : server(url)
    );
    open(withEvent());
    ask.mockReturnValue(true); // Yes, publish.
    await click('[data-publish]');
    expect(calls('/api/admin/post-publish')).toHaveLength(1);

    expect($<HTMLButtonElement>('[data-command="event"]').disabled).toBe(true);
    await press('Change');
    expect(dialog().open).toBe(false);
  });
});

/**
 * iOS can drop the tab while the camera is open, without asking: what is in the
 * form has to be on the phone already.
 */
describe('the page dropped with the form open', () => {
  const KEY = `post-event:${ID}`;
  const banner = () => $('[data-event-kept]');
  const offered = () =>
    banner().hidden ? '' : $('[data-event-kept-text]').textContent;
  const value = (name: string) => field(name).value;
  const heading = () => $('[data-event-heading]').textContent;
  /** The tab goes, saying nothing, and the post is opened again. */
  function reopen(draft = content()) {
    stop!();
    open(draft);
  }

  it('offers a new event back, and saves it once', async () => {
    open();
    await add();
    fill({ name: 'Art night', date: '2999-01-09', description: 'Paint ' });

    reopen();

    expect(dialog().open).toBe(false);
    expect(offered()).toContain('“Art night”');
    await click('[data-event-kept-open]');
    expect(heading()).toBe('Add an event');
    expect(value('date')).toBe('2999-01-09');
    expect(value('description')).toBe('Paint ');
    expect($('[data-event-restored]').hidden).toBe(false);
    await save();

    expect((await events()).map((block) => block.attrs)).toEqual([
      attrs({ description: 'Paint' }),
    ]);
    expect(banner().hidden).toBe(true);
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('offers changes to an event back, and changes that one', async () => {
    open(withEvent());
    await press('Change');
    fill({ location: 'Boyd Park' });

    reopen(withEvent());
    await click('[data-event-kept-open]');

    expect(heading()).toBe('Change event');
    expect(value('location')).toBe('Boyd Park');
    await save();
    expect((await events()).map((block) => block.attrs)).toEqual([
      attrs({ location: 'Boyd Park' }),
    ]);
  });

  it('adds it as new when the event is not in the post any more', async () => {
    open(withEvent());
    await press('Change');
    fill({ location: 'Boyd Park' });

    reopen();
    await click('[data-event-kept-open]');

    expect(heading()).toBe('Add an event');
    await save();
    expect((await events()).map((block) => block.attrs)).toEqual([
      attrs({ location: 'Boyd Park' }),
    ]);
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it.each([
    ['+ Event', () => content(), add],
    ['Change', () => withEvent(), () => press('Change')],
  ])('brings it back at “%s” too', async (_how, draft, reach) => {
    open(draft());
    await reach();
    fill({ name: 'Typed before' });

    reopen(draft());
    await reach();

    expect(value('name')).toBe('Typed before');
    // And it can still be thrown away, which asks.
    ask.mockReturnValueOnce(true);
    await cancel();
    expect(ask).toHaveBeenCalled();
    expect(localStorage.getItem(KEY)).toBeNull();
    expect(banner().hidden).toBe(true);
  });

  it('keeps one while another is being written', async () => {
    open(withEvent());
    await press('Change');
    fill({ location: 'Boyd Park' });
    reopen(withEvent());

    await add();
    fill({ name: 'A second one', date: '2999-02-02' });
    await save();

    expect(offered()).toContain('“Art night”');
    await click('[data-event-kept-open]');
    expect(value('location')).toBe('Boyd Park');
  });

  it('keeps the photo that had arrived', async () => {
    open();
    await add();
    fill({ name: 'Art night', date: '2999-01-09' });
    await pickPhoto();
    await arrive(A);

    reopen();
    await click('[data-event-kept-open]');
    await save();

    expect((await events())[0].attrs).toMatchObject({
      photo: { mediaId: A },
    });
  });

  it('can be thrown away from the notice, which asks first', async () => {
    open();
    await add();
    fill({ name: 'Art night' });
    reopen();

    ask.mockReturnValueOnce(false);
    await click('[data-event-kept-drop]');
    expect(offered()).toContain('Art night');

    ask.mockReturnValueOnce(true);
    await click('[data-event-kept-drop]');
    expect(banner().hidden).toBe(true);
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it.each([
    ['saved', async () => save()],
    [
      'thrown away',
      async () => {
        ask.mockReturnValueOnce(true);
        await cancel();
      },
    ],
  ])('keeps nothing once the event is %s', async (_how, finish) => {
    open();
    await add();
    fill({ name: 'Art night', date: '2999-01-09' });
    expect(localStorage.getItem(KEY)).not.toBeNull();

    await finish();

    expect(localStorage.getItem(KEY)).toBeNull();
    expect(banner().hidden).toBe(true);
  });

  it('keeps nothing of a form only looked at, or put back as it was', async () => {
    open(withEvent());
    await press('Change');
    expect(localStorage.getItem(KEY)).toBeNull();

    fill({ location: 'Boyd Park' });
    fill({ location: SHOP });

    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it.each([
    [
      'full',
      {
        getItem: () => null,
        removeItem: () => {},
        setItem: () => {
          throw new DOMException('full', 'QuotaExceededError');
        },
      },
    ],
    [
      'blocked',
      {
        getItem: () => {
          throw new Error('blocked');
        },
        removeItem: () => {
          throw new Error('blocked');
        },
        setItem: () => {
          throw new Error('blocked');
        },
      },
    ],
  ])('still takes an event when storage is %s', async (_how, storage) => {
    vi.stubGlobal('localStorage', storage);
    open();
    await add();
    fill({ name: 'Art night', date: '2999-01-09' });
    await save();

    expect(cards()).toHaveLength(1);
    expect(banner().hidden).toBe(true);
  });

  it('ignores what is kept if it cannot be read', () => {
    localStorage.setItem(KEY, '{"new":{"name":7}');

    open();

    expect(banner().hidden).toBe(true);
  });
});
