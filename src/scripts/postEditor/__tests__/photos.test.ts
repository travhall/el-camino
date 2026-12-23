// @vitest-environment happy-dom
/**
 * Photos from the phone: shrinking, sending, and what the editor does while a
 * photo is on its way or did not make it.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Block, PostContent } from '@/lib/posts/types';
import { init } from '../index';
import {
  createUploads,
  fitWithin,
  resizePhoto,
  sendPhoto,
  UNREADABLE,
} from '../photos';

const ID = 'p1';
const MARK = `post-uploads:${ID}`;
const A = 'a'.repeat(32);
const B = 'b'.repeat(32);
const C = 'c'.repeat(32);

// ---- The phone and the network, faked --------------------------------------

/** What each file decodes to; a file named `bad…` cannot be read. */
const bitmap = vi.fn(async (file: File) => {
  if (file.name.startsWith('bad'))
    throw new DOMException('no', 'EncodingError');
  return { width: 4000, height: 3000, close: vi.fn() };
});
const context = {
  fillStyle: '',
  imageSmoothingQuality: 'low',
  fillRect: vi.fn(),
  drawImage: vi.fn(),
};
/** How big the JPEG comes out at each quality. */
let jpegSize: (quality: number) => number = () => 1000;
const drawn: { width: number; height: number; quality: number }[] = [];

/** An upload the test answers. */
class Sent {
  static all: Sent[] = [];
  status = 0;
  responseText = '';
  timeout = 0;
  headers: Record<string, string> = {};
  url = '';
  body: FormData | null = null;
  upload: { onprogress: ((event: unknown) => void) | null } = {
    onprogress: null,
  };
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;
  ontimeout: (() => void) | null = null;
  open(_method: string, url: string) {
    this.url = url;
  }
  setRequestHeader(name: string, value: string) {
    this.headers[name] = value;
  }
  send(body: FormData) {
    this.body = body;
    Sent.all.push(this);
  }
  aborted = false;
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

const wait = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
/** Answer the upload that is waiting. */
async function arrive(mediaId: string) {
  Sent.all.at(-1)!.respond(200, { ok: true, mediaId });
  await wait();
}
const photoFile = (name = 'a.jpg') =>
  new File(['x'], name, { type: 'image/jpeg' });

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  Sent.all = [];
  drawn.length = 0;
  jpegSize = () => 1000;
  bitmap.mockClear();
  context.fillRect.mockClear();
  context.drawImage.mockClear();
  vi.stubGlobal('createImageBitmap', bitmap);
  vi.stubGlobal('XMLHttpRequest', Sent);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    context as unknown as CanvasRenderingContext2D
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (
    this: HTMLCanvasElement,
    done,
    type,
    quality
  ) {
    drawn.push({
      width: this.width,
      height: this.height,
      quality: quality as number,
    });
    done(new Blob([new Uint8Array(jpegSize(quality as number))], { type }));
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('shrinking a photo', () => {
  it.each([
    [4000, 3000, 2000, 1500],
    [3000, 4000, 1500, 2000],
    [800, 600, 800, 600],
    [2000, 2000, 2000, 2000],
    [9000, 2, 2000, 1],
  ])('fits %i×%i into %i×%i', (w, h, width, height) => {
    expect(fitWithin(w, h)).toEqual({ width, height });
  });

  it('draws it the right way up, on white, as a JPEG', async () => {
    const made = await resizePhoto(photoFile());

    // Said, not assumed: a sideways phone photo must arrive upright.
    expect(bitmap).toHaveBeenCalledWith(expect.any(File), {
      imageOrientation: 'from-image',
    });
    expect(made).toMatchObject({ width: 2000, height: 1500 });
    expect(made.blob.type).toBe('image/jpeg');
    expect(drawn).toEqual([{ width: 2000, height: 1500, quality: 0.85 }]);
    // JPEG has no transparency: what was see-through would turn black.
    expect(context.fillRect).toHaveBeenCalledWith(0, 0, 2000, 1500);
    expect(context.fillRect.mock.invocationCallOrder[0]).toBeLessThan(
      context.drawImage.mock.invocationCallOrder[0]
    );
  });

  it('lowers the quality until it is small enough to send', async () => {
    jpegSize = (quality) => (quality > 0.65 ? 4_100_000 : 3_000_000);

    const made = await resizePhoto(photoFile());

    expect(drawn.map((d) => d.quality)).toEqual([0.85, 0.75, 0.65]);
    expect(made.blob.size).toBe(3_000_000);
  });

  it('gives up rather than send one that is still too big', async () => {
    jpegSize = () => 4_100_000;

    await expect(resizePhoto(photoFile())).rejects.toThrow(UNREADABLE);
    expect(drawn.at(-1)!.quality).toBe(0.6);
  });

  it('says so when the phone cannot read it', async () => {
    await expect(resizePhoto(photoFile('bad.heic'))).rejects.toThrow(
      "That photo couldn't be read. Try a JPEG or take a screenshot of it."
    );
  });
});

describe('sending a photo', () => {
  const send = () => {
    const progress = vi.fn();
    const sent = sendPhoto(new Blob(['x']), progress);
    return { sent, progress, request: Sent.all.at(-1)! };
  };

  it('posts it as a file and reports how far it is', async () => {
    const { sent, progress, request } = send();
    request.upload.onprogress!({
      lengthComputable: true,
      loaded: 1,
      total: 4,
    });
    request.respond(200, { ok: true, mediaId: A });

    await expect(sent).resolves.toBe(A);
    expect(progress).toHaveBeenCalledWith(0.25);
    expect(request.url).toBe('/api/admin/media-upload');
    expect(request.headers.Accept).toBe('application/json');
    expect(request.body!.get('file')).toBeInstanceOf(Blob);
    expect(request.timeout).toBeGreaterThan(0);
  });

  it.each([
    [401, { ok: false }, 'You are signed out.'],
    [413, { ok: false, message: 'That photo is too big.' }, 'too big'],
    [500, 'no', 'That photo did not upload.'],
    [200, { ok: true }, 'That photo did not upload.'],
  ])('says why after a %i', async (status, body, words) => {
    const { sent, request } = send();
    request.respond(status, body);

    await expect(sent).rejects.toThrow(words);
  });

  it.each(['onerror', 'ontimeout', 'onabort'] as const)(
    'says there is no connection on %s',
    async (event) => {
      const { sent, request } = send();
      request[event]!();

      await expect(sent).rejects.toThrow('No connection.');
    }
  );
});

describe('several photos', () => {
  it('are sent one at a time, in the order picked', async () => {
    const uploads = createUploads();
    const first = uploads.add(photoFile('1.jpg'));
    const second = uploads.add(photoFile('2.jpg'));
    await wait();

    expect(Sent.all).toHaveLength(1);
    expect(uploads.get(second)!.state).toBe('waiting');
    await arrive(A);
    await arrive(B);

    expect(uploads.get(first)!.result!.mediaId).toBe(A);
    expect(uploads.get(second)!.result!.mediaId).toBe(B);
    expect(bitmap.mock.calls.map(([file]) => file.name)).toEqual([
      '1.jpg',
      '2.jpg',
    ]);
  });
});

describe('a photo that is called off', () => {
  const picked = (uploads: ReturnType<typeof createUploads>, name: string) =>
    uploads.add(photoFile(name));
  const decoded = () => bitmap.mock.calls.map(([file]) => file.name);

  it('is never read or sent if it was still waiting', async () => {
    const uploads = createUploads();
    picked(uploads, '1.jpg');
    const second = picked(uploads, '2.jpg');
    picked(uploads, '3.jpg');
    await wait();

    uploads.cancel(second);
    await arrive(A);

    expect(decoded()).toEqual(['1.jpg', '3.jpg']);
    expect(Sent.all).toHaveLength(2);
    expect(uploads.get(second)!.state).toBe('failed');
  });

  it('stops the request on its way, and the next one goes', async () => {
    const uploads = createUploads();
    const first = picked(uploads, '1.jpg');
    const second = picked(uploads, '2.jpg');
    await wait();

    uploads.cancel(first);
    await wait();

    expect(Sent.all[0].aborted).toBe(true);
    expect(uploads.get(first)!.state).toBe('failed');
    expect(uploads.get(first)!.error!.message).not.toContain('connection');
    expect(Sent.all).toHaveLength(2);
    await arrive(B);
    expect(uploads.get(second)!.result!.mediaId).toBe(B);
  });

  it('is not sent if called off while being read', async () => {
    let read!: () => void;
    bitmap.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          read = () => resolve({ width: 4, height: 3, close: vi.fn() });
        })
    );
    const uploads = createUploads();
    const id = picked(uploads, '1.jpg');
    await wait();

    uploads.cancel(id);
    read();
    await wait();

    expect(Sent.all).toHaveLength(0);
    expect(uploads.get(id)!.state).toBe('failed');
  });

  it('can be tried again, even before the first try has wound down', async () => {
    const uploads = createUploads();
    const id = picked(uploads, '1.jpg');
    await wait();

    uploads.cancel(id);
    uploads.retry(id);
    await wait();

    expect(uploads.get(id)!.state).toBe('uploading');
    await arrive(A);
    expect(uploads.get(id)!.result!.mediaId).toBe(A);
  });

  it('leaves a finished one as it is', async () => {
    const uploads = createUploads();
    const id = picked(uploads, '1.jpg');
    await wait();
    await arrive(A);

    uploads.cancel(id);

    expect(uploads.get(id)!.state).toBe('done');
  });
});

// ---- In the editor ---------------------------------------------------------

const paragraph = (text: string): Block => ({
  type: 'paragraph',
  content: [{ type: 'text', text }],
});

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

const photoBlock = (mediaId: string): Block => ({
  type: 'photo',
  attrs: { mediaId, width: 800, height: 600, alt: '', caption: '' },
});

/** The parts of the editor page the script uses. */
const PAGE = `
  <a data-nav href="/admin/orders">Orders</a>
  <form data-logout action="/api/admin-logout" method="post"></form>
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
    <div data-cover>
      <img data-cover-image hidden />
      <p data-cover-status hidden></p>
      <a data-cover-sign-in href="/admin/login" target="_blank" hidden></a>
      <button type="button" data-cover-pick></button>
      <button type="button" data-cover-retry hidden></button>
      <button type="button" data-cover-remove hidden></button>
      <input type="file" data-cover-file hidden />
    </div>
    <div data-toolbar>
      <button type="button" data-command="photo">+ Photo</button>
      <input type="file" data-photo-file hidden />
    </div>
    <form data-post-action action="/api/admin/post-trash" method="post">
      <input type="hidden" name="etag" value="e1" />
      <button type="submit">Delete</button>
    </form>
  </div>`;

const fetchMock = vi.fn();
const go = vi.fn();
const reload = vi.fn();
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
  stop = init({ go, reload });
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
/** Click the button with these words. */
const press = async (words: string, within = '[data-editor]') => {
  const button = all(`${within} button`).find(
    (one) => one.textContent === words && !one.hidden
  );
  expect(button, words).toBeDefined();
  button!.click();
  await wait();
};

async function pick(selector: string, ...files: File[]) {
  const input = $<HTMLInputElement>(selector);
  Object.defineProperty(input, 'files', { value: files, configurable: true });
  input.dispatchEvent(new Event('change'));
  await wait();
}
const pickPhotos = (...names: string[]) =>
  pick('[data-photo-file]', ...names.map(photoFile));

/** What the server was last given, once autosave has had its moment. */
async function saved(): Promise<PostContent> {
  await wait(1500);
  const sent = fetchMock.mock.calls.filter(
    ([url]) => url === '/api/admin/post-save'
  );
  return JSON.parse(sent.at(-1)![1].body).content;
}
const savedCalls = () =>
  fetchMock.mock.calls.filter(([url]) => url === '/api/admin/post-save');
const published = () =>
  fetchMock.mock.calls.filter(([url]) => url === '/api/admin/post-publish');
const photos = () => all('[data-editor] [data-photo]');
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

describe('photos in the editor', () => {
  beforeEach(() => {
    go.mockReset();
    reload.mockReset();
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

  it('opens the phone’s picker from "+ Photo"', async () => {
    open();
    const picker = vi.spyOn($<HTMLInputElement>('[data-photo-file]'), 'click');

    await click('[data-command="photo"]');

    expect(picker).toHaveBeenCalled();
  });

  it('shows a placeholder with progress, and saves nothing of it', async () => {
    open();

    await pickPhotos('a.jpg');
    await wait(1500);

    expect(photos()).toHaveLength(1);
    expect(photos()[0].textContent).toContain('Uploading photo');
    Sent.all[0].upload.onprogress!({
      lengthComputable: true,
      loaded: 1,
      total: 2,
    });
    expect($<HTMLProgressElement>('progress').value).toBe(0.5);
    expect(savedCalls()).toHaveLength(0);
    // Typed while it uploads: saved without it.
    $<HTMLTextAreaElement>('[data-field="title"]').value = 'New';
    $('[data-field="title"]').dispatchEvent(new Event('input'));
    expect((await saved()).doc.content).toEqual([paragraph('Body')]);
  });

  it('puts several in the post in the order picked', async () => {
    open();

    await pickPhotos('1.jpg', '2.jpg', '3.jpg');
    await arrive(A);
    await arrive(B);
    await arrive(C);

    expect((await saved()).doc.content).toEqual([
      paragraph('Body'),
      ...[A, B, C].map((id) => ({
        type: 'photo',
        attrs: {
          mediaId: id,
          width: 2000,
          height: 1500,
          alt: '',
          caption: '',
        },
      })),
    ]);
    expect(
      all('[data-photo] img').map((img) => img.getAttribute('src'))
    ).toEqual([A, B, C].map((id) => `/media/${id}`));
  });

  it('lets alt text and a caption be written, keeping the field focused', async () => {
    open(content({ doc: { type: 'doc', content: [photoBlock(A)] } }));
    const [alt, caption] = all('[data-photo] input') as HTMLInputElement[];

    alt.focus();
    alt.value = 'A deck';
    alt.dispatchEvent(new Event('input', { bubbles: true }));
    caption.value = 'In today';
    caption.dispatchEvent(new Event('input', { bubbles: true }));

    expect((await saved()).doc.content).toEqual([
      {
        type: 'photo',
        attrs: {
          ...(photoBlock(A) as never as { attrs: object }).attrs,
          alt: 'A deck',
          caption: 'In today',
        },
      },
    ]);
    expect(document.activeElement).toBe(alt);
    expect(alt.isConnected).toBe(true);
    expect(alt.maxLength).toBe(1000);
    // Under 16px an iPhone zooms in on a field, and stays zoomed.
    for (const field of [alt, caption]) {
      expect(field.classList).toContain('text-base!');
    }
  });

  it('removes a photo', async () => {
    open(
      content({
        doc: { type: 'doc', content: [paragraph('Body'), photoBlock(A)] },
      })
    );

    await press('Remove');

    expect(photos()).toHaveLength(0);
    // The line that was there to type on after it stays.
    expect((await saved()).doc.content).toEqual([
      paragraph('Body'),
      { type: 'paragraph' },
    ]);
  });

  it('keeps a failed photo to try again, and will not publish without it', async () => {
    open();
    await pickPhotos('a.jpg');
    Sent.all[0].onerror!();
    await wait();

    expect(photos()[0].textContent).toContain('No connection.');
    expect(guarded()).toBe(true);
    await click('[data-publish]');
    expect(notice()).toBe(
      'Not published. A photo did not upload. Try again or remove it.'
    );
    expect(published()).toHaveLength(0);

    await press('Try again');
    expect(photos()[0].textContent).toContain('Uploading photo');
    await arrive(A);

    expect((await saved()).doc.content.at(-1)).toMatchObject({
      attrs: { mediaId: A },
    });
    expect(guarded()).toBe(false);
  });

  it('publishes once a failed photo is removed', async () => {
    open();
    await pickPhotos('a.jpg');
    Sent.all[0].onerror!();
    await wait();

    await press('Remove');
    expect(notice()).toBe('');
    await click('[data-publish]');

    expect($('[data-publish-confirmed]').dataset.confirm).toBe(
      'Publish this post?'
    );
    expect(guarded()).toBe(false);
  });

  it('says a photo could not be read, and offers no second try', async () => {
    open();

    await pickPhotos('bad.heic');

    expect(photos()[0].textContent).toContain(UNREADABLE);
    expect(photos()[0].textContent).not.toContain('Try again');
    expect(Sent.all).toHaveLength(0);
  });

  it('says it is signed out and keeps the photo for after', async () => {
    open();
    await pickPhotos('a.jpg');
    Sent.all[0].respond(401, { ok: false });
    await wait();

    expect(photos()[0].textContent).toContain('You are signed out.');
    const signIn = $<HTMLAnchorElement>('[data-editor] [data-photo] a');
    expect(signIn.target).toBe('_blank');
    await press('Try again');
    await arrive(A);

    expect(photos()[0].querySelector('img')).not.toBeNull();
  });

  it('will not publish or leave while one is on its way', async () => {
    open();
    await pickPhotos('a.jpg', 'b.jpg');
    const still =
      '2 photos are still uploading. Wait for them to finish, or remove them.';

    await click('[data-publish]');
    expect(notice()).toBe(`Not published. ${still}`);
    expect(published()).toHaveLength(0);

    for (const link of ['[data-back]', '[data-preview]', '[data-nav]']) {
      expect(allowed(link), link).toBe(false);
      await wait();
    }
    expect(go).not.toHaveBeenCalled();
    expect(notice()).toBe(still);
    expect(allowed('[data-logout]', 'submit')).toBe(false);
    const submit = vi
      .spyOn($<HTMLFormElement>('form[data-post-action]'), 'submit')
      .mockImplementation(() => {});
    expect(allowed('form[data-post-action]', 'submit')).toBe(false);
    await wait();
    expect(submit).not.toHaveBeenCalled();
    expect(guarded()).toBe(true);
    // The sign-in link opens elsewhere, so it is free.
    $('[data-signed-out]').hidden = false;
    expect(allowed('[data-signed-out]')).toBe(true);

    // Once they are in, the warning goes and so does the hold.
    await arrive(A);
    await arrive(B);
    expect(notice()).toBe('');
    expect(guarded()).toBe(false);
    await click('[data-back]');
    expect(go).toHaveBeenCalledWith('/admin/content/posts');
  });

  it('will not publish if a photo was picked while it was saving', async () => {
    let answer!: (response: Response) => void;
    fetchMock.mockImplementation(
      () => new Promise<Response>((resolve) => (answer = resolve))
    );
    open();
    $<HTMLTextAreaElement>('[data-field="title"]').value = 'New';
    $('[data-field="title"]').dispatchEvent(new Event('input'));
    await click('[data-publish]');

    await pickPhotos('a.jpg');
    answer(respond(200, { ok: true, etag: 'e2' }));
    await wait();

    expect(notice()).toContain('still uploading');
    expect($('[data-publish-confirmed]').dataset.confirm).toBeUndefined();
  });

  it('does not copy, reload or restore over a photo on its way', async () => {
    localStorage.setItem(
      `post-draft:${ID}`,
      JSON.stringify({ content: content({ title: 'Older' }), at: 1 })
    );
    open();
    await pickPhotos('a.jpg');

    for (const button of [
      '[data-restore]',
      '[data-keep-copy]',
      '[data-open-newer]',
    ]) {
      await click(button);
      expect(notice(), button).toContain('still uploading');
    }

    expect(reload).not.toHaveBeenCalled();
    expect(go).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(photos()).toHaveLength(1);
  });

  it('says on the next visit that a photo was lost with the page', async () => {
    open();
    await pickPhotos('a.jpg');
    expect(localStorage.getItem(MARK)).not.toBeNull();
    stop!();

    open();

    expect(notice()).toContain('A photo had not finished uploading');
    expect(localStorage.getItem(MARK)).toBeNull();
  });

  it('says nothing next time when the photo arrived', async () => {
    open();
    await pickPhotos('a.jpg');
    await arrive(A);

    expect(localStorage.getItem(MARK)).toBeNull();
  });

  it('brings the photo back on undo, finished', async () => {
    open();
    await pickPhotos('a.jpg');
    const editorEl = $('[data-editor] .ProseMirror');
    const key = (k: string, shiftKey = false) =>
      editorEl.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: k,
          ctrlKey: true,
          shiftKey,
          bubbles: true,
          cancelable: true,
        })
      );

    key('z');
    expect(photos()).toHaveLength(0);
    await arrive(A);
    key('z', true);
    await wait();

    expect(photos()[0].querySelector('img')!.getAttribute('src')).toBe(
      `/media/${A}`
    );
    // Undo does not turn a finished photo back into a placeholder.
    key('z');
    expect(all('progress')).toHaveLength(0);
  });

  it('keeps a photo on its way through cut and paste', async () => {
    open();
    await pickPhotos('a.jpg');
    const { editor } = $('[data-editor] .ProseMirror') as unknown as {
      editor: import('@tiptap/core').Editor;
    };
    const html = editor.getHTML();

    let at = -1;
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === 'photo') at = pos;
    });
    editor.commands.setNodeSelection(at);
    editor.commands.deleteSelection();
    expect(photos()).toHaveLength(0);
    expect(Sent.all[0].aborted).toBe(false);
    editor.commands.insertContent(html.slice(html.indexOf('<div')));
    await arrive(A);

    expect(photos()).toHaveLength(1);
    expect((await saved()).doc.content).toContainEqual(
      expect.objectContaining({ type: 'photo' })
    );
  });

  it('stops the upload of a removed photo, and undo offers another try', async () => {
    open();
    await pickPhotos('a.jpg', 'b.jpg');

    // The one still waiting, then the one on its way.
    all('[data-editor] [aria-label="Remove photo"]')[1].click();
    all('[data-editor] [aria-label="Remove photo"]')[0].click();
    await wait();

    expect(Sent.all).toHaveLength(1);
    expect(Sent.all[0].aborted).toBe(true);
    expect(bitmap).toHaveBeenCalledTimes(1);
    expect(guarded()).toBe(false);

    $('[data-editor] .ProseMirror').dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'z',
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      })
    );
    await wait();

    await press('Try again');
    await arrive(A);
    expect(photos()[0].querySelector('img')).not.toBeNull();
  });

  it('shows the restored photo where another one was', async () => {
    const other: Block = {
      type: 'photo',
      attrs: { mediaId: B, width: 300, height: 400, alt: 'B', caption: '' },
    };
    localStorage.setItem(
      `post-draft:${ID}`,
      JSON.stringify({
        content: content({ doc: { type: 'doc', content: [other] } }),
        at: 1,
      })
    );
    open(content({ doc: { type: 'doc', content: [photoBlock(A)] } }));

    await click('[data-restore]');

    const picture = photos()[0].querySelector('img')!;
    expect(picture.getAttribute('src')).toBe(`/media/${B}`);
    expect([picture.width, picture.height]).toEqual([300, 400]);
    expect(photos()[0].querySelector('input')!.value).toBe('B');
  });

  describe('while publishing', () => {
    const pickers = [
      '[data-command="photo"]',
      '[data-photo-file]',
      '[data-cover-pick]',
      '[data-cover-file]',
    ];
    const off = () =>
      pickers.map((picker) => $<HTMLButtonElement>(picker).disabled);
    let answer!: (response: Response) => void;

    beforeEach(() => {
      fetchMock.mockImplementation(
        () => new Promise<Response>((resolve) => (answer = resolve))
      );
    });

    it('takes no new photo, and does again if it is refused', async () => {
      open();
      await click('[data-publish]');
      await click('[data-publish-confirmed]');
      expect(published()).not.toHaveLength(0);

      expect(off()).toEqual([true, true, true, true]);
      answer(respond(500, { ok: false, message: 'No.' }));
      await wait();

      expect(off()).toEqual([false, false, false, false]);
    });

    it('takes them again after a lost connection', async () => {
      fetchMock.mockImplementation(async () => {
        throw new TypeError('offline');
      });
      open();

      await click('[data-publish]');
      await click('[data-publish-confirmed]');
      await vi.advanceTimersByTimeAsync(2000); // Asked once more first.

      expect(off()).toEqual([false, false, false, false]);
    });

    it('stays shut on the way to the published page', async () => {
      open();
      await click('[data-publish]');
      await click('[data-publish-confirmed]');

      answer(respond(200, { ok: true, etag: 'p' }));
      await wait();

      expect(go).toHaveBeenCalled();
      expect(off()).toEqual([true, true, true, true]);
    });
  });

  describe('the cover', () => {
    const image = () => $<HTMLImageElement>('[data-cover-image]');
    const status = () =>
      $('[data-cover-status]').hidden
        ? ''
        : $('[data-cover-status]').textContent;

    it('is set, replaced and removed', async () => {
      open();
      expect($('[data-cover-pick]').textContent).toBe('Add a cover photo');
      expect($('[data-cover-remove]').hidden).toBe(true);
      const picker = vi.spyOn(
        $<HTMLInputElement>('[data-cover-file]'),
        'click'
      );
      await click('[data-cover-pick]');
      expect(picker).toHaveBeenCalled();

      await pick('[data-cover-file]', photoFile());
      expect(status()).toContain('Uploading');
      await arrive(A);
      expect((await saved()).cover).toEqual({
        mediaId: A,
        width: 2000,
        height: 1500,
      });
      expect(image().getAttribute('src')).toBe(`/media/${A}`);
      expect(image().hidden).toBe(false);
      expect($('[data-cover-pick]').textContent).toBe('Replace cover photo');

      await pick('[data-cover-file]', photoFile('b.jpg'));
      await arrive(B);
      expect((await saved()).cover!.mediaId).toBe(B);

      await click('[data-cover-remove]');
      expect((await saved()).cover).toBeNull();
      expect(image().hidden).toBe(true);
    });

    it('calls off the first when a second is picked while it uploads', async () => {
      open();
      await pick('[data-cover-file]', photoFile());

      await pick('[data-cover-file]', photoFile('b.jpg'));

      expect(Sent.all[0].aborted).toBe(true);
      expect(Sent.all).toHaveLength(2);
      await arrive(B);
      expect((await saved()).cover!.mediaId).toBe(B);
    });

    it('does not offer to try one that cannot be read again', async () => {
      open();
      await pick('[data-cover-file]', photoFile('bad.heic'));

      await click('[data-publish]');

      expect($('[data-cover-retry]').hidden).toBe(true);
      expect(notice()).toBe(
        'Not published. The cover photo could not be read. Cancel it or pick another under Post settings.'
      );
    });

    it('holds publishing while it uploads or after it failed', async () => {
      open();
      await pick('[data-cover-file]', photoFile());

      await click('[data-publish]');
      expect(notice()).toBe(
        'Not published. The cover photo is still uploading. Wait for it, or cancel it under Post settings.'
      );
      Sent.all[0].onerror!();
      await wait();
      await click('[data-publish]');
      expect(notice()).toBe(
        'Not published. The cover photo did not upload. Try again or cancel it under Post settings.'
      );
      expect(status()).toContain('No connection.');

      await click('[data-cover-retry]');
      await arrive(A);
      expect(status()).toBe('');
      expect((await saved()).cover!.mediaId).toBe(A);
    });

    it('keeps the old cover when a new one is cancelled', async () => {
      const cover = { mediaId: A, width: 800, height: 600 };
      open(content({ cover }));
      await pick('[data-cover-file]', photoFile());
      expect($('[data-cover-remove]').textContent).toBe('Cancel this photo');

      await click('[data-cover-remove]');
      expect(Sent.all[0].aborted).toBe(true);

      expect(image().getAttribute('src')).toBe(`/media/${A}`);
      expect(guarded()).toBe(false);
      expect(savedCalls()).toHaveLength(0);
    });

    it('takes back its warning when a failed one is cancelled', async () => {
      open();
      await pick('[data-cover-file]', photoFile());
      Sent.all[0].onerror!();
      await wait();
      await click('[data-publish]');

      await click('[data-cover-remove]');

      expect(notice()).toBe('');
      expect(localStorage.getItem(MARK)).toBeNull();
      expect(guarded()).toBe(false);
    });

    it('offers to sign in when signed out', async () => {
      open();
      await pick('[data-cover-file]', photoFile());
      Sent.all[0].respond(401, { ok: false });
      await wait();

      expect(status()).toContain('You are signed out.');
      expect($('[data-cover-sign-in]').hidden).toBe(false);
    });

    it('is only a warning when missing', async () => {
      open();

      await click('[data-publish]');

      expect($('[data-publish-confirmed]').dataset.confirmWarning).toBe(
        'No cover photo'
      );
    });

    it('comes back with restored text', async () => {
      localStorage.setItem(
        `post-draft:${ID}`,
        JSON.stringify({
          content: content({ cover: { mediaId: C, width: 1, height: 1 } }),
          at: 1,
        })
      );
      open();

      await click('[data-restore]');

      expect(image().getAttribute('src')).toBe(`/media/${C}`);
    });
  });
});
