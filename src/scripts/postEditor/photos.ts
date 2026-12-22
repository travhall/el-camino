/**
 * A photo from the phone: shrunk here, sent to `media-upload`, one at a time.
 * No editor code: the cover picker uses it too.
 */

const MAX_EDGE = 2000;
/** Under the route's limit, which is Netlify's. */
const MAX_BYTES = 4_000_000;
const QUALITIES = [0.85, 0.75, 0.65, 0.6];
/** A weak signal is slow; a request left hanging would hold up the rest. */
const SEND_MS = 120_000;

export const UNREADABLE =
  "That photo couldn't be read. Try a JPEG or take a screenshot of it.";
const NOT_SENT = 'That photo did not upload.';
const CALLED_OFF = 'That photo was removed before it uploaded.';

class PhotoError extends Error {
  constructor(
    message: string,
    readonly reason: 'unreadable' | 'signed-out' | 'failed' = 'failed'
  ) {
    super(message);
  }
}

export function fitWithin(w: number, h: number, max = MAX_EDGE) {
  const scale = Math.min(1, max / Math.max(w, h));
  return {
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale)),
  };
}

const jpeg = (canvas: HTMLCanvasElement, quality: number) =>
  new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/jpeg', quality)
  );

/**
 * A JPEG no wider or taller than 2000px. Drawing it again leaves behind all the
 * file said about itself, where it was taken included.
 */
export async function resizePhoto(
  file: File
): Promise<{ blob: Blob; width: number; height: number }> {
  let bitmap: ImageBitmap;
  try {
    // Turns a sideways phone photo upright. It is what current browsers do by
    // default; older ones did not.
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new PhotoError(UNREADABLE, 'unreadable');
  }
  const { width, height } = fitWithin(bitmap.width, bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  try {
    const context = canvas.getContext('2d')!;
    // JPEG has no transparency: see-through parts would come out black.
    context.fillStyle = '#fff';
    context.fillRect(0, 0, width, height);
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, 0, 0, width, height);
    for (const quality of QUALITIES) {
      const blob = await jpeg(canvas, quality);
      if (!blob) break;
      if (blob.size <= MAX_BYTES) return { blob, width, height };
    }
    throw new PhotoError(UNREADABLE, 'unreadable');
  } finally {
    bitmap.close();
    // A phone caps the memory all canvases share.
    canvas.width = canvas.height = 0;
  }
}

/** The new photo's id. `XMLHttpRequest`, as `fetch` cannot say how far it is. */
export function sendPhoto(
  blob: Blob,
  onProgress: (sent: number) => void,
  signal?: AbortSignal
): Promise<string> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open('POST', '/api/admin/media-upload');
    // So that signed out is a 401, not a redirect to the login page.
    request.setRequestHeader('Accept', 'application/json');
    request.timeout = SEND_MS;
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(event.loaded / event.total);
    };
    request.onload = () => {
      if (request.status === 401) {
        return reject(
          new PhotoError(
            'You are signed out. Sign in, then try again.',
            'signed-out'
          )
        );
      }
      let body: { ok?: unknown; mediaId?: unknown; message?: unknown } = {};
      try {
        body = JSON.parse(request.responseText) ?? {};
      } catch {
        // Not our answer: a gateway's error page.
      }
      if (body.ok === true && typeof body.mediaId === 'string') {
        return resolve(body.mediaId);
      }
      const why = typeof body.message === 'string' ? body.message : NOT_SENT;
      reject(new PhotoError(why));
    };
    request.onerror =
      request.ontimeout =
      request.onabort =
        () => reject(new PhotoError(`No connection. ${NOT_SENT}`));
    const form = new FormData();
    form.set('file', blob, 'photo.jpg');
    request.send(form);
    signal?.addEventListener('abort', () => request.abort());
  });
}

export interface Upload {
  state: 'waiting' | 'uploading' | 'done' | 'failed';
  /** From 0 to 1. */
  progress: number;
  error?: { message: string; reason: PhotoError['reason'] };
  result?: { mediaId: string; width: number; height: number };
}

/** A picked file, and what calls its latest try off. */
type Job = Upload & { file: File; abort?: AbortController };

/** The photos picked on this page. They live only as long as it does. */
export function createUploads() {
  const all = new Map<string, Job>();
  const listeners = new Set<() => void>();
  // One after another: decoding several at once can run a phone out of memory.
  let queue = Promise.resolve();

  const changed = () => listeners.forEach((listener) => listener());

  /** One try. Once called off, it no longer has a say in how the photo is. */
  async function run(upload: Job, signal: AbortSignal) {
    if (signal.aborted) return;
    upload.state = 'uploading';
    upload.progress = 0;
    changed();
    try {
      const { blob, width, height } = await resizePhoto(upload.file);
      if (signal.aborted) return;
      const mediaId = await sendPhoto(
        blob,
        (sent) => {
          upload.progress = sent;
          changed();
        },
        signal
      );
      if (signal.aborted) return;
      upload.result = { mediaId, width, height };
      upload.state = 'done';
    } catch (failure) {
      if (signal.aborted) return;
      upload.error =
        failure instanceof PhotoError
          ? { message: failure.message, reason: failure.reason }
          : { message: NOT_SENT, reason: 'failed' };
      upload.state = 'failed';
    }
    changed();
  }

  const enqueue = (upload: Job) => {
    const { signal } = (upload.abort = new AbortController());
    queue = queue.then(() => run(upload, signal)).catch(console.error);
  };

  return {
    /** The new upload's name. */
    add(file: File): string {
      // Not `randomUUID`, which old phones lack.
      const id = `u${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
      const upload = { file, state: 'waiting' as const, progress: 0 };
      all.set(id, upload);
      enqueue(upload);
      return id;
    },
    retry(id: string) {
      const upload = all.get(id);
      if (upload?.state !== 'failed') return;
      upload.state = 'waiting';
      upload.error = undefined;
      changed();
      enqueue(upload);
    },
    /**
     * The writer dropped it: it is not sent, or no longer. It is left as
     * failed, so that undo brings back something that can be tried again.
     */
    cancel(id: string) {
      const upload = all.get(id);
      if (upload?.state !== 'waiting' && upload?.state !== 'uploading') return;
      upload.abort!.abort();
      upload.state = 'failed';
      upload.error = { message: CALLED_OFF, reason: 'failed' };
      changed();
    },
    get: (id: string): Upload | undefined => all.get(id),
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

export type Uploads = ReturnType<typeof createUploads>;

/** Photos on their way, and photos that did not make it. */
export interface Waiting {
  busy: number;
  failed: number;
}

/** Why the page should not be left or published yet; null if it may be. */
export function waitingMessage(
  body: Waiting,
  cover: Upload['state'] | null,
  /** The cover picked cannot be tried again. */
  coverUnreadable = false
): string | null {
  const words: string[] = [];
  const many = (n: number, one: string, several: string) =>
    n === 1 ? `A photo ${one}` : `${n} photos ${several}`;
  if (body.failed) {
    words.push(
      `${many(body.failed, 'did not upload. Try again or remove it', 'did not upload. Try again or remove them')}.`
    );
  } else if (body.busy) {
    words.push(
      `${many(body.busy, 'is still uploading. Wait for it to finish, or remove it', 'are still uploading. Wait for them to finish, or remove them')}.`
    );
  }
  if (coverUnreadable) {
    words.push(
      'The cover photo could not be read. Cancel it or pick another under Post settings.'
    );
  } else if (cover === 'failed') {
    words.push(
      'The cover photo did not upload. Try again or cancel it under Post settings.'
    );
  } else if (cover) {
    words.push(
      'The cover photo is still uploading. Wait for it, or cancel it under Post settings.'
    );
  }
  return words.length ? words.join(' ') : null;
}
