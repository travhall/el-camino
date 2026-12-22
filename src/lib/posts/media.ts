/**
 * Uploaded images, on Netlify Blobs. An image is named by a hash of its bytes,
 * so an address never changes what it serves. Its type is read from the bytes,
 * never taken from the uploader, and only JPEG, PNG and WebP are kept (no SVG,
 * which can carry script).
 */
import { createHash } from 'node:crypto';
import { getStore } from '@netlify/blobs';

export type ImageType = 'image/jpeg' | 'image/png' | 'image/webp';

const ID = /^[a-f0-9]{32}$/;

const store = () => getStore({ name: 'media', consistency: 'strong' });

const startsWith = (bytes: Uint8Array, signature: number[], at = 0) =>
  signature.every((byte, i) => bytes[at + i] === byte);

const ascii = (text: string) => [...text].map((char) => char.charCodeAt(0));

export function sniffImageType(bytes: Uint8Array): ImageType | null {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(bytes, [0x89, ...ascii('PNG'), 0x0d, 0x0a, 0x1a, 0x0a])) {
    return 'image/png';
  }
  if (startsWith(bytes, ascii('RIFF')) && startsWith(bytes, ascii('WEBP'), 8)) {
    return 'image/webp';
  }
  return null;
}

/** The new image's id. Rejects anything that is not an image we serve. */
export async function saveImage(bytes: Uint8Array): Promise<string> {
  if (!sniffImageType(bytes)) throw new Error('Not a JPEG, PNG or WebP image');
  // A copy, so a view into a larger buffer stores only its own bytes.
  const own = new Uint8Array(bytes);
  const id = createHash('sha256').update(own).digest('hex').slice(0, 32);
  await store().set(id, own.buffer);
  return id;
}

/** Null if there is no such image; rejects if the store cannot be read. */
export async function readImage(
  id: string
): Promise<{ bytes: ArrayBuffer; type: ImageType } | null> {
  if (!ID.test(id)) return null;
  const bytes: ArrayBuffer | null = await store().get(id, {
    type: 'arrayBuffer',
  });
  if (!bytes) return null;
  const type = sniffImageType(new Uint8Array(bytes));
  return type && { bytes, type };
}
