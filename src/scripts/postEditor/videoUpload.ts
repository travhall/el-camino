/**
 * A clip from the phone (plan 260): our server signs it, then the file goes
 * straight to Cloudinary. No editor code, and nothing from
 * `lib/posts/cloudinary`, which needs the API secret.
 */
import { createQueue, UploadError } from './photos';

/** As much as Cloudinary's free plan takes. */
const MAX_CLIP_BYTES = 100 * 1024 * 1024;
/** A weak signal is slow, so what ends a try is standing still this long. */
const STALL_MS = 60_000;
/** All of it is sent: Cloudinary may take a while to say so. */
const ANSWER_MS = 120_000;

const NOT_SENT = 'That video did not upload.';
const CALLED_OFF = 'That video was removed before it uploaded.';
const REFUSED =
  'The video service refused that clip. Put it on YouTube and paste the link.';

/** Why this file will not be sent; null if it will. */
export function checkClip(file: { size: number; type: string }): string | null {
  if (!file.type.startsWith('video/')) return 'Pick a video file.';
  if (file.size > MAX_CLIP_BYTES) {
    return 'That clip is over 100 MB. Post it on YouTube and paste the link.';
  }
  return null;
}

/** A POST that gives up when it stops moving. */
function post(
  url: string,
  {
    body = null,
    headers = {},
    signal,
    onProgress,
  }: {
    body?: FormData | null;
    headers?: Record<string, string>;
    signal?: AbortSignal;
    onProgress?: (sent: number) => void;
  }
): Promise<{ status: number; body: Record<string, unknown> }> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new UploadError(CALLED_OFF));
    const request = new XMLHttpRequest();
    request.open('POST', url);
    for (const [name, value] of Object.entries(headers)) {
      request.setRequestHeader(name, value);
    }
    const stop = () => request.abort();
    let timer: ReturnType<typeof setTimeout>;
    const allow = (ms: number) => {
      clearTimeout(timer);
      timer = setTimeout(stop, ms);
    };
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', stop);
    };
    if (onProgress) {
      request.upload.onprogress = (event) => {
        allow(STALL_MS);
        if (event.lengthComputable) onProgress(event.loaded / event.total);
      };
      request.upload.onload = () => allow(ANSWER_MS);
    }
    request.onload = () => {
      done();
      let answer: Record<string, unknown> = {};
      try {
        answer = JSON.parse(request.responseText) ?? {};
      } catch {
        // Not an answer of theirs: a gateway's error page.
      }
      resolve({ status: request.status, body: answer });
    };
    request.onerror = request.onabort = () => {
      done();
      reject(new UploadError(`No connection. ${NOT_SENT}`));
    };
    signal?.addEventListener('abort', stop);
    allow(STALL_MS);
    request.send(body);
  });
}

/** Permission to send one file, good for this try only. */
async function askToSign(signal?: AbortSignal) {
  const { status, body } = await post('/api/admin/video-signature', {
    // So that signed out is a 401, not a redirect to the login page.
    headers: { Accept: 'application/json' },
    signal,
  });
  if (status === 401) {
    throw new UploadError(
      'You are signed out. Sign in, then try again.',
      'signed-out'
    );
  }
  const { uploadUrl, fields, message } = body;
  if (status !== 200 || typeof uploadUrl !== 'string' || !fields) {
    throw new UploadError(typeof message === 'string' ? message : NOT_SENT);
  }
  return { uploadUrl, fields: fields as Record<string, string> };
}

export interface Clip {
  publicId: string;
  width: number;
  height: number;
}

/** What the store takes (lib/posts/validate): else the post would not save. */
const isClip = ({ publicId, width, height }: Record<string, unknown>) =>
  typeof publicId === 'string' &&
  /^[\w\-/]{1,200}$/.test(publicId) &&
  [width, height].every((n) => Number.isInteger(n) && (n as number) > 0);

/**
 * Whether the same file would only be refused again. A refusal of our signature
 * would not: each try is signed afresh, and Cloudinary takes one for an hour.
 * Nor would one for being busy.
 */
const isRefusal = (status: number, why: string) =>
  status >= 400 &&
  status < 500 &&
  ![401, 408, 420, 429].includes(status) &&
  !/signature|stale request/i.test(why);

/** `XMLHttpRequest`, as `fetch` cannot say how far it is. */
export async function uploadClip(
  file: File,
  onProgress: (fraction: number) => void,
  signal?: AbortSignal
): Promise<Clip> {
  const { uploadUrl, fields } = await askToSign(signal);
  const form = new FormData();
  // All of them, unchanged: the signature covers them.
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  form.set('file', file);
  const { status, body } = await post(uploadUrl, {
    body: form,
    signal,
    onProgress,
  });
  const clip = {
    publicId: body.public_id,
    width: body.width,
    height: body.height,
  };
  if (status !== 200 || !isClip(clip)) {
    console.error('[posts] Cloudinary refused the clip:', status, body.error);
    const why = String((body.error as { message?: unknown })?.message ?? '');
    if (isRefusal(status, why)) throw new UploadError(REFUSED, 'refused');
    throw new UploadError(NOT_SENT);
  }
  return clip as Clip;
}

/** The clips picked on this page. */
export const createVideoUploads = () =>
  createQueue(uploadClip, { notSent: NOT_SENT, calledOff: CALLED_OFF });

export type VideoUploads = ReturnType<typeof createVideoUploads>;
