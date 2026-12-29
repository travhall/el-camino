// @vitest-environment happy-dom
/**
 * A clip from the phone: what is refused, how it is sent to Cloudinary, and
 * what the editor does while it is on its way or did not make it.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Editor } from '@tiptap/core';
import type { Block, PostContent } from '@/lib/posts/types';
import { createEditor, init } from '../index';
import { toDoc } from '../toDoc';
import { createVideoUploads, checkClip, uploadClip } from '../videoUpload';

const ID = 'p1';
const MARK = `post-video-uploads:${ID}`;
const SIGN = '/api/admin/video-signature';
const CLOUD = 'https://api.cloudinary.com/v1_1/demo/video/upload';
const FIELDS = {
  eager: 'e',
  eager_async: 'true',
  public_id: 'posts/abc123',
  type: 'private',
  timestamp: '1700000000',
  api_key: 'k',
  signature: 's',
};
const DONE = { public_id: 'posts/abc123', width: 720, height: 1280 };
const TOO_BIG =
  'That clip is over 100 MB. Post it on YouTube and paste the link.';
const WAIT = 'Wait for the video to finish uploading.';
const LOST = 'No connection. That video did not upload.';
const REFUSED =
  'The video service refused that clip. Put it on YouTube and paste the link.';

/** A request the test answers. */
class Sent {
  static all: Sent[] = [];
  method = '';
  url = '';
  status = 0;
  responseText = '';
  headers: Record<string, string> = {};
  body: FormData | null = null;
  upload: {
    onprogress: ((event: unknown) => void) | null;
    onload: (() => void) | null;
  } = { onprogress: null, onload: null };
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;
  aborted = false;
  open(method: string, url: string) {
    this.method = method;
    this.url = url;
  }
  setRequestHeader(name: string, value: string) {
    this.headers[name] = value;
  }
  send(body: FormData | null) {
    this.body = body;
    Sent.all.push(this);
  }
  abort() {
    if (this.aborted) return;
    this.aborted = true;
    this.onabort?.();
  }
  respond(status: number, body: unknown) {
    this.status = status;
    this.responseText = typeof body === 'string' ? body : JSON.stringify(body);
    this.onload!();
  }
  progress(loaded: number, total = 4) {
    this.upload.onprogress!({ lengthComputable: true, loaded, total });
  }
}

const wait = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
const last = () => Sent.all.at(-1)!;
const asked = () => Sent.all.filter((one) => one.url === SIGN);
const uploaded = () => Sent.all.filter((one) => one.url === CLOUD);
/** Answer the request for a signature. */
async function sign() {
  last().respond(200, { uploadUrl: CLOUD, fields: FIELDS });
  await wait();
}
/** Answer the upload as Cloudinary does. */
async function arrive(body: object = DONE) {
  last().respond(200, body);
  await wait();
}

const clip = (name = 'a.mov', type = 'video/quicktime', size?: number) => {
  const file = new File(['x'], name, { type });
  if (size !== undefined) {
    Object.defineProperty(file, 'size', { value: size });
  }
  return file;
};

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  Sent.all = [];
  vi.stubGlobal('XMLHttpRequest', Sent);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('checking a clip before it is sent', () => {
  it('refuses one over 100 MB, with where to put it instead', () => {
    expect(
      checkClip({ size: 101 * 1024 * 1024, type: 'video/quicktime' })
    ).toBe(TOO_BIG);
    expect(checkClip({ size: 100 * 1024 * 1024 + 1, type: 'video/mp4' })).toBe(
      TOO_BIG
    );
  });

  it('takes one of 100 MB or less', () => {
    expect(
      checkClip({ size: 100 * 1024 * 1024, type: 'video/quicktime' })
    ).toBeNull();
    expect(checkClip({ size: 1, type: 'video/mp4' })).toBeNull();
  });

  it.each(['image/jpeg', 'audio/mp4', ''])('refuses the type %j', (type) => {
    expect(checkClip({ size: 1, type })).toBe('Pick a video file.');
  });
});

describe('uploading a clip', () => {
  function send(signal?: AbortSignal) {
    const progress = vi.fn();
    const sent = uploadClip(clip(), progress, signal);
    sent.catch(() => {});
    return { sent, progress };
  }

  it('gets a signature, then sends the file with what was signed', async () => {
    const { sent, progress } = send();
    expect(last().method).toBe('POST');
    expect(last().url).toBe(SIGN);
    expect(last().headers).toEqual({ Accept: 'application/json' });
    await sign();

    expect(last().url).toBe(CLOUD);
    const body = last().body!;
    expect((body.get('file') as File).name).toBe('a.mov');
    for (const [name, value] of Object.entries(FIELDS)) {
      expect(body.get(name)).toBe(value);
    }
    expect([...body.keys()]).toHaveLength(Object.keys(FIELDS).length + 1);
    last().progress(1);
    expect(progress).toHaveBeenLastCalledWith(0.25);
    await arrive();

    await expect(sent).resolves.toEqual({
      publicId: 'posts/abc123',
      width: 720,
      height: 1280,
    });
  });

  it.each([
    [401, { ok: false }, 'You are signed out. Sign in, then try again.'],
    [
      404,
      { ok: false, message: 'Video uploads are not set up.' },
      'Video uploads are not set up.',
    ],
    [502, '<html>', 'That video did not upload.'],
    [200, { ok: true }, 'That video did not upload.'],
  ])('says why it got no signature after a %i', async (status, body, words) => {
    const { sent } = send();
    last().respond(status, body);

    await expect(sent).rejects.toThrow(words);
    expect(uploaded()).toHaveLength(0);
  });

  it.each([
    [400, { error: { message: 'Invalid Signature' } }],
    [500, 'oh'],
    [200, {}],
    [200, { public_id: 'posts/a.b', width: 1, height: 1 }],
    [200, { public_id: 'posts/a' }],
    [200, { public_id: 'posts/a', width: 0, height: 0 }],
  ])('takes a %i with %j for not uploaded', async (status, body) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { sent } = send();
    await sign();
    last().respond(status, body);

    await expect(sent).rejects.toThrow('That video did not upload.');
  });

  const answered = async (status: number, message: string) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { sent } = send();
    await sign();
    last().respond(status, { error: { message } });
    return sent;
  };

  it.each([
    [400, 'File size too large. Got 104857601. Maximum is 104857600.'],
    [400, 'Unsupported video format or file'],
    [403, 'Not allowed'],
    [413, ''],
  ])(
    'says a %i refusal is of the clip, which would be refused again',
    async (status, message) => {
      await expect(answered(status, message)).rejects.toMatchObject({
        message: REFUSED,
        reason: 'refused',
      });
    }
  );

  it.each([
    [400, 'Stale request - reported time is more than 1 hour ago'],
    [401, 'Invalid Signature 0a1b. String to sign - timestamp=1.'],
    [401, ''],
    [408, ''],
    [420, 'Rate Limit Exceeded'],
    [429, ''],
    [500, 'General Error'],
  ])(
    'lets a %i with %j be tried again, as a new try may pass',
    async (status, message) => {
      await expect(answered(status, message)).rejects.toMatchObject({
        message: 'That video did not upload.',
        reason: 'failed',
      });
    }
  );

  it('says there is no connection when the request fails', async () => {
    const { sent } = send();
    await sign();
    last().onerror!();

    await expect(sent).rejects.toThrow(LOST);
  });

  it('gives up on a signature that never comes', async () => {
    const { sent } = send();
    await wait(60_000);

    expect(last().aborted).toBe(true);
    await expect(sent).rejects.toThrow(LOST);
  });

  it('gives up on a stalled upload, but not a slow one', async () => {
    const { sent } = send();
    await sign();
    const upload = last();
    // Ten minutes in all, never a minute without moving.
    for (let step = 1; step <= 12; step++) {
      await wait(50_000);
      upload.progress(step, 100);
    }
    expect(upload.aborted).toBe(false);

    await wait(60_000);

    expect(upload.aborted).toBe(true);
    await expect(sent).rejects.toThrow(LOST);
  });

  it('waits longer for the answer once all of it is sent', async () => {
    const { sent } = send();
    await sign();
    const upload = last();
    upload.progress(4);
    upload.upload.onload!();

    await wait(110_000);
    expect(upload.aborted).toBe(false);
    await wait(10_000);

    expect(upload.aborted).toBe(true);
    await expect(sent).rejects.toThrow(LOST);
  });

  it('stops the request it is on when called off', async () => {
    const early = new AbortController();
    const first = send(early.signal);
    early.abort();
    expect(last().aborted).toBe(true);
    await expect(first.sent).rejects.toThrow();
    expect(uploaded()).toHaveLength(0);

    const late = new AbortController();
    const second = send(late.signal);
    await sign();
    late.abort();
    expect(last().aborted).toBe(true);
    await expect(second.sent).rejects.toThrow();
  });
});

// ---- In the editor ---------------------------------------------------------

const paragraph = (text: string): Block => ({
  type: 'paragraph',
  content: [{ type: 'text', text }],
});
const videoBlock: Block = {
  type: 'video',
  attrs: { publicId: 'posts/abc123', width: 720, height: 1280 },
};

const content = (over: Partial<PostContent> = {}): PostContent => ({
  title: 'A post',
  doc: { type: 'doc', content: [paragraph('Body')] },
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
  <a data-nav href="/admin/orders">Orders</a>
  <div data-post-editor>
    <a data-back href="/admin/content/posts">Posts</a>
    <p data-save-state></p>
    <a data-signed-out hidden href="/admin/login" target="_blank">Sign in</a>
    <a data-preview href="/admin/content/posts/preview/p1">Preview</a>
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
    <textarea data-field="title"></textarea>
    <div data-editor></div>
    <div data-toolbar>
      <input type="file" data-video-file accept="video/*" hidden />
      <div data-video-menu hidden>
        <button type="button" data-command="videoUpload">Upload a clip</button>
        <button type="button" data-command="videoLink">Paste a link</button>
      </div>
      <button type="button" data-command="video">+ Video</button>
    </div>
    <form data-post-action action="/api/admin/post-trash" method="post">
      <input type="hidden" name="etag" value="e1" />
      <button type="submit">Delete</button>
    </form>
  </div>`;

const fetchMock = vi.fn();
let stop: (() => void) | undefined;

const respond = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status });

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
  stop = init({ go: vi.fn(), reload: vi.fn() });
}

const $ = <T extends HTMLElement = HTMLElement>(selector: string) =>
  document.querySelector<T>(selector)!;
const all = (selector: string) => [
  ...document.querySelectorAll<HTMLElement>(selector),
];
const click = async (selector: string) => {
  $(selector).click();
  await wait();
};
/** Click the button with these words on the video's card. */
const press = async (words: string) => {
  const button = all('[data-editor] [data-video] button').find(
    (one) => one.textContent === words
  );
  expect(button, words).toBeDefined();
  button!.click();
  await wait();
};

async function pick(file: File | null = clip()) {
  const input = $<HTMLInputElement>('[data-video-file]');
  Object.defineProperty(input, 'files', {
    value: file ? [file] : [],
    configurable: true,
  });
  input.dispatchEvent(new Event('change', { bubbles: true }));
  await wait();
}

const calls = (url: string) =>
  fetchMock.mock.calls.filter(([called]) => called === url);
/** What the server was last given, once autosave has had its moment. */
async function saved(): Promise<PostContent> {
  await wait(1500);
  return JSON.parse(calls('/api/admin/post-save').at(-1)![1].body).content;
}
const cards = () => all('[data-editor] [data-video]');
const notice = () =>
  $('[data-notice]').hidden ? '' : $('[data-notice]').textContent;
/** Whether closing the page now would ask first. */
const guarded = () => {
  const leaving = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(leaving);
  return leaving.defaultPrevented;
};
/** Whether a click or submit was let through. */
const allowed = (selector: string, type = 'click') =>
  $(selector).dispatchEvent(
    new Event(type, { bubbles: true, cancelable: true })
  );

describe('a clip in the editor', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (url: string) =>
      url === '/api/admin/post-save'
        ? respond(200, { ok: true, etag: 'e2' })
        : respond(200, { ok: true, etag: 'p', id: 'copy1' })
    );
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    stop?.();
    document.body.innerHTML = '';
  });

  it('opens the phone’s picker from "Upload a clip"', async () => {
    open();
    const picker = vi.spyOn($<HTMLInputElement>('[data-video-file]'), 'click');
    await click('[data-command="video"]');

    await click('[data-command="videoUpload"]');

    expect(picker).toHaveBeenCalled();
    expect($('[data-video-menu]').hidden).toBe(true);
  });

  it('does nothing when the picker is dismissed', async () => {
    open(content({ doc: { type: 'doc', content: [videoBlock] } }));

    $('[data-video-file]').dispatchEvent(
      new Event('cancel', { bubbles: true })
    );
    await pick(null);
    await wait(1500);

    expect(cards()).toHaveLength(1);
    expect(notice()).toBe('');
    expect(Sent.all).toHaveLength(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    [clip('big.mov', 'video/quicktime', 101 * 1024 * 1024), TOO_BIG],
    [clip('a.jpg', 'image/jpeg'), 'Pick a video file.'],
  ])('refuses %o at once', async (file, words) => {
    open();

    await pick(file);

    expect(notice()).toBe(words);
    expect(cards()).toHaveLength(0);
    expect(Sent.all).toHaveLength(0);
    expect(guarded()).toBe(false);
  });

  it('takes back what was said of a refused file once a clip is taken', async () => {
    open();
    await pick(clip('big.mov', 'video/quicktime', 101 * 1024 * 1024));
    expect(notice()).toBe(TOO_BIG);

    await pick();

    expect(notice()).toBe('');
    expect(cards()).toHaveLength(1);
  });

  it('shows how far it is, and saves nothing of the placeholder', async () => {
    open();

    await pick();

    expect(cards()).toHaveLength(1);
    expect(cards()[0].textContent).toContain(
      'Uploading video… Keep this page open and the screen on.'
    );
    await sign();
    last().progress(2);
    expect($<HTMLProgressElement>('progress').value).toBe(0.5);
    expect(cards()[0].textContent).toContain('50%');
    await wait(1500);
    expect(calls('/api/admin/post-save')).toHaveLength(0);
    // Typed while it uploads: saved without it.
    $<HTMLTextAreaElement>('[data-field="title"]').value = 'New';
    $('[data-field="title"]').dispatchEvent(new Event('input'));
    expect((await saved()).doc.content).toEqual([paragraph('Body')]);
    expect(localStorage.getItem(`post-draft:${ID}`)).toBeNull();
  });

  it('sends one clip at a time, and says the next is waiting', async () => {
    open();
    await pick(clip('1.mov'));
    await pick(clip('2.mov'));

    expect(asked()).toHaveLength(1);
    expect(cards()[1].textContent).toContain('Waiting to upload…');
    await sign();
    await arrive();

    expect(asked()).toHaveLength(2);
    expect(cards()[1].textContent).toContain('Uploading video…');
  });

  it('puts the video in the post once it arrives', async () => {
    open();
    await pick();
    await sign();

    await arrive();

    expect(cards()[0].textContent).toContain(
      'Uploaded video. It may take a few minutes before it plays.'
    );
    expect((await saved()).doc.content).toEqual([
      paragraph('Body'),
      videoBlock,
    ]);
    expect(guarded()).toBe(false);
    expect(localStorage.getItem(MARK)).toBeNull();
  });

  it('will not publish or be left while it is on its way', async () => {
    open();
    await pick();
    await sign();

    await click('[data-publish]');

    expect(notice()).toBe(`Not published. ${WAIT}`);
    expect(calls('/api/admin/post-publish')).toHaveLength(0);
    expect(guarded()).toBe(true);
    expect(allowed('[data-nav]')).toBe(false);
    expect(notice()).toBe(WAIT);
    expect(allowed('[data-preview]')).toBe(false);
    expect(allowed('[data-post-action]', 'submit')).toBe(false);
    await click('[data-back]');
    expect(notice()).toBe(WAIT);

    await arrive();

    expect(notice()).toBe('');
    expect(allowed('[data-nav]')).toBe(true);
  });

  it('can be removed, which stops the upload', async () => {
    open();
    await pick();
    await sign();
    const upload = last();

    await press('Remove');

    expect(upload.aborted).toBe(true);
    expect(cards()).toHaveLength(0);
    expect(guarded()).toBe(false);
    expect(localStorage.getItem(MARK)).toBeNull();
    // The line that was there to type on after it stays, as with a photo.
    expect((await saved()).doc.content).toEqual([
      paragraph('Body'),
      { type: 'paragraph' },
    ]);
  });

  const editor = () =>
    ($('[data-editor] .ProseMirror') as unknown as { editor: Editor }).editor;
  /** As Backspace does on a card that is selected: no "Remove" tapped. */
  async function deleteCard(index = 0) {
    // Apart from what was done before, so that undo undoes only this.
    await wait(600);
    const found: number[] = [];
    editor().state.doc.descendants((node, pos) => {
      if (node.type.name === 'video') found.push(pos);
    });
    editor().commands.setNodeSelection(found[index]);
    editor().commands.deleteSelection();
    await wait();
  }

  it('stops a clip deleted from the text, and starts the next', async () => {
    open();
    await pick(clip('wrong.mov'));
    await pick(clip('right.mov'));
    await sign();
    const upload = last();

    await deleteCard(0);
    // Not at once: it may be on its way to being pasted back.
    await wait(9000);
    expect(upload.aborted).toBe(false);
    expect(asked()).toHaveLength(1);
    await wait(1000);

    expect(upload.aborted).toBe(true);
    expect(asked()).toHaveLength(2);
    await sign();
    expect((last().body!.get('file') as File).name).toBe('right.mov');
  });

  it('stops one taken out by select-all', async () => {
    open();
    await pick();
    await sign();
    const upload = last();

    editor().commands.selectAll();
    editor().commands.deleteSelection();
    await wait(10_000);

    expect(cards()).toHaveLength(0);
    expect(upload.aborted).toBe(true);
  });

  it('never sends a waiting one that was taken out', async () => {
    open();
    await pick(clip('1.mov'));
    await pick(clip('2.mov'));
    await sign();

    await deleteCard(1);
    await wait(10_000);
    await arrive();

    expect(asked()).toHaveLength(1);
  });

  it('leaves alone one that is soon back, as after cut and paste', async () => {
    open();
    await pick();
    await sign();
    const upload = last();

    await deleteCard();
    await wait(5000);
    editor().commands.undo();
    await wait(20_000);

    expect(cards()).toHaveLength(1);
    expect(upload.aborted).toBe(false);
    // Taken out again, it has the whole time again.
    await deleteCard();
    await wait(9000);
    expect(upload.aborted).toBe(false);
  });

  it('offers to try again when one stopped that way is brought back', async () => {
    open();
    await pick();
    await sign();
    await deleteCard();
    await wait(10_000);

    editor().commands.undo();
    await wait();

    expect(cards()[0].textContent).toContain(
      'That video was removed before it uploaded.'
    );
    await press('Try again');
    expect(asked()).toHaveLength(2);
  });

  it('stops one whose adding was undone', async () => {
    open();
    await pick();
    await sign();
    const upload = last();

    editor().commands.undo();
    await wait(10_000);

    expect(cards()).toHaveLength(0);
    expect(upload.aborted).toBe(true);
  });

  it('keeps the file after a failure, and signs afresh to try again', async () => {
    open();
    await pick();
    await sign();
    last().onerror!();
    await wait();

    expect(cards()[0].textContent).toContain(LOST);
    expect(guarded()).toBe(true);
    await click('[data-publish]');
    expect(notice()).toBe(
      'Not published. A video did not upload. Try again or remove it.'
    );

    await press('Try again');
    expect(asked()).toHaveLength(2);
    await sign();
    expect((last().body!.get('file') as File).name).toBe('a.mov');
    await arrive();

    expect((await saved()).doc.content).toEqual([
      paragraph('Body'),
      videoBlock,
    ]);
  });

  it('does not offer to send a refused clip again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    open();
    await pick();
    await sign();

    last().respond(400, { error: { message: 'File size too large.' } });
    await wait();

    expect(cards()[0].textContent).toContain(REFUSED);
    expect(
      [...cards()[0].querySelectorAll('button')].map((one) => one.textContent)
    ).toEqual(['↑', '↓', 'Remove']);
  });

  it('ends a stalled upload in "Try again"', async () => {
    open();
    await pick();
    await sign();

    await wait(60_000);

    expect(cards()[0].querySelector('progress')).toBeNull();
    expect(cards()[0].textContent).toContain('Try again');
  });

  it('offers to sign in when signed out, and to try again', async () => {
    open();
    await pick();
    last().respond(401, { ok: false });
    await wait();

    expect(cards()[0].textContent).toContain('You are signed out.');
    const signIn = cards()[0].querySelector('a')!;
    expect(signIn.target).toBe('_blank');
    await press('Try again');
    expect(asked()).toHaveLength(2);
  });

  it('notes an upload for the next visit, in case the page is dropped', async () => {
    open();
    await pick();
    await sign();

    expect(localStorage.getItem(MARK)).toBe('1');
    expect(localStorage.getItem(`post-uploads:${ID}`)).toBeNull();
    stop!();
    open();

    expect(notice()).toBe(
      'A video had not finished uploading when this page was last closed. Check your post and add it again if it is missing.'
    );
    expect(localStorage.getItem(MARK)).toBeNull();
  });

  it('adds nothing while a publish is on its way', async () => {
    let answer!: (response: Response) => void;
    fetchMock.mockImplementation((url: string) =>
      url === '/api/admin/post-publish'
        ? new Promise((resolve) => (answer = resolve))
        : Promise.resolve(respond(200, { ok: true, etag: 'e2' }))
    );
    open();
    const controls = () =>
      all('[data-toolbar] :is(button, input)').map(
        (one) => (one as HTMLButtonElement).disabled
      );

    await click('[data-publish]');
    await click('[data-publish-confirmed]');
    expect(controls()).toEqual([true, true, true, true]);
    answer(respond(400, { ok: false, message: 'No.' }));
    await wait();

    expect(controls()).toEqual([false, false, false, false]);
  });

  it('survives being cut and pasted while on its way', async () => {
    const uploads = createVideoUploads();
    const id = uploads.add(clip());
    const holder = document.createElement('div');
    const doc = { type: 'doc' as const, content: [paragraph('Body')] };
    const editor = createEditor(
      holder,
      doc,
      () => {},
      undefined,
      undefined,
      uploads
    );
    editor.commands.insertContentAt(0, {
      type: 'video',
      attrs: { upload: id },
    });
    const html = editor.getHTML();
    editor.commands.setContent(html);

    let kept: unknown = null;
    editor.state.doc.descendants((node) => {
      if (node.type.name === 'video') kept = node.attrs.upload;
    });
    expect(kept).toBe(id);
    expect(toDoc(editor.getJSON()).content).toEqual(doc.content);
    editor.destroy();
    uploads.cancel(id);
  });
});
