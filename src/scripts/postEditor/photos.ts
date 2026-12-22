/**
 * A photo from the phone: shrunk here, sent to `media-upload`, one at a time.
 * Clips from the phone wait in the same kind of line (videoUpload.ts).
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

/** Why a file did not make it, in words for the writer. */
export class UploadError extends Error {
  constructor(
    message: string,
    readonly reason:
      'unreadable' | 'refused' | 'signed-out' | 'failed' = 'failed'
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
    throw new UploadError(UNREADABLE, 'unreadable');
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
    throw new UploadError(UNREADABLE, 'unreadable');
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
          new UploadError(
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
      reject(new UploadError(why));
    };
    request.onerror =
      request.ontimeout =
      request.onabort =
        () => reject(new UploadError(`No connection. ${NOT_SENT}`));
    const form = new FormData();
    form.set('file', blob, 'photo.jpg');
    request.send(form);
    signal?.addEventListener('abort', () => request.abort());
  });
}

export interface Photo {
  mediaId: string;
  width: number;
  height: number;
}

export interface Upload<R = Photo> {
  state: 'waiting' | 'uploading' | 'done' | 'failed';
  /** From 0 to 1. */
  progress: number;
  error?: { message: string; reason: UploadError['reason'] };
  result?: R;
}

/** A picked file, and what calls its latest try off. */
type Job<R> = Upload<R> & { file: File; abort?: AbortController };

/**
 * Files picked on this page, sent one at a time. They live only as long as it
 * does. `send` rejects with an `UploadError`.
 */
export function createQueue<R>(
  send: (
    file: File,
    onProgress: (sent: number) => void,
    signal: AbortSignal
  ) => Promise<R>,
  words: { notSent: string; calledOff: string }
) {
  const all = new Map<string, Job<R>>();
  const listeners = new Set<() => void>();
  // One after another: decoding several photos at once can run a phone out of
  // memory, and several clips would share a weak signal.
  let queue = Promise.resolve();

  const changed = () => listeners.forEach((listener) => listener());

  /** One try. Once called off, it no longer has a say in how the file is. */
  async function run(upload: Job<R>, signal: AbortSignal) {
    if (signal.aborted) return;
    upload.state = 'uploading';
    upload.progress = 0;
    changed();
    try {
      const result = await send(
        upload.file,
        (sent) => {
          upload.progress = sent;
          changed();
        },
        signal
      );
      if (signal.aborted) return;
      upload.result = result;
      upload.state = 'done';
    } catch (failure) {
      if (signal.aborted) return;
      upload.error =
        failure instanceof UploadError
          ? { message: failure.message, reason: failure.reason }
          : { message: words.notSent, reason: 'failed' };
      upload.state = 'failed';
    }
    changed();
  }

  const enqueue = (upload: Job<R>) => {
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
      upload.error = { message: words.calledOff, reason: 'failed' };
      changed();
    },
    get: (id: string): Upload<R> | undefined => all.get(id),
    /** Those waiting to be sent, or being sent. */
    onTheWay: (): string[] =>
      [...all.keys()].filter((id) => {
        const { state } = all.get(id)!;
        return state === 'waiting' || state === 'uploading';
      }),
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

async function shrinkAndSend(
  file: File,
  onProgress: (sent: number) => void,
  signal: AbortSignal
): Promise<Photo> {
  const { blob, width, height } = await resizePhoto(file);
  // Called off while being read.
  if (signal.aborted) throw new UploadError(CALLED_OFF);
  const mediaId = await sendPhoto(blob, onProgress, signal);
  return { mediaId, width, height };
}

/** The photos picked on this page. */
export const createUploads = () =>
  createQueue(shrinkAndSend, { notSent: NOT_SENT, calledOff: CALLED_OFF });

export type Uploads = ReturnType<typeof createUploads>;

/** Files on their way, and files that did not make it. */
export interface Waiting {
  busy: number;
  failed: number;
}

/** Why the page should not be left or published yet; null if it may be. */
export function waitingMessage(
  body: Waiting,
  cover: Upload['state'] | null,
  /** The cover picked cannot be tried again. */
  coverUnreadable = false,
  videos: Waiting = { busy: 0, failed: 0 }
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
  if (videos.failed) {
    words.push(
      videos.failed === 1
        ? 'A video did not upload. Try again or remove it.'
        : `${videos.failed} videos did not upload. Try again or remove them.`
    );
  } else if (videos.busy) {
    words.push('Wait for the video to finish uploading.');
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
