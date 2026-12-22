/**
 * One photo that is set, replaced or removed: the cover under "Post settings"
 * (a legal page has none), and an event's photo in its form. The old one stays
 * until a new one has arrived.
 */
import type { Cover } from '@/lib/posts/types';
import { mediaPath } from '@/lib/posts/mediaPath';
import type { Upload, Uploads } from './photos';

/** Which elements are its own (`data-<prefix>-…`), and what it says. */
const COVER = {
  prefix: 'cover',
  words: {
    add: 'Add a cover photo',
    replace: 'Replace cover photo',
    remove: 'Remove cover photo',
    uploading: 'Uploading the cover photo…',
  },
};

export function createCover(
  root: HTMLElement,
  uploads: Uploads,
  get: () => Cover | null,
  set: (cover: Cover | null) => void,
  /** An upload was dropped, which nothing else would hear of. */
  cancelled: () => void,
  { prefix, words }: typeof COVER = COVER
) {
  const holder = root.querySelector<HTMLElement>(`[data-${prefix}]`);
  if (!holder) {
    return {
      draw: () => {},
      drop: () => {},
      waiting: () => null,
      unreadable: () => false,
      stop: () => {},
    };
  }
  const find = <T extends HTMLElement = HTMLButtonElement>(selector: string) =>
    holder.querySelector<T>(selector)!;
  const part = <T extends HTMLElement = HTMLButtonElement>(name: string) =>
    find<T>(`[data-${prefix}-${name}]`);
  const image = part<HTMLImageElement>('image');
  const status = part<HTMLElement>('status');
  const signIn = part<HTMLAnchorElement>('sign-in');
  const pick = part('pick');
  const retry = part('retry');
  const remove = part('remove');
  const input = part<HTMLInputElement>('file');
  /** The upload that is to be the photo. */
  let coming: string | null = null;

  function draw() {
    const found = coming ? uploads.get(coming) : undefined;
    if (found?.result) {
      coming = null;
      // Draws again, as does everything that hears of a change.
      set(found.result);
      return draw();
    }
    const cover = get();
    image.hidden = !cover;
    if (cover) {
      const src = mediaPath(cover.mediaId);
      if (image.getAttribute('src') !== src) image.src = src;
      image.width = cover.width;
      image.height = cover.height;
    }
    const failed = found?.state === 'failed';
    status.hidden = !found;
    status.textContent = !found
      ? ''
      : failed
        ? found.error!.message
        : `${words.uploading} ${Math.round(found.progress * 100)}%`;
    signIn.hidden = found?.error?.reason !== 'signed-out';
    retry.hidden = !failed || unreadable();
    remove.hidden = !found && !cover;
    remove.textContent = found ? 'Cancel this photo' : words.remove;
    pick.textContent = cover ? words.replace : words.add;
  }

  /** The file itself will not do: there is nothing to try again. */
  const unreadable = () =>
    coming !== null && uploads.get(coming)?.error?.reason === 'unreadable';

  /** The photo on its way is not wanted any more. */
  function drop() {
    if (!coming) return;
    const dropped = coming;
    coming = null;
    uploads.cancel(dropped);
  }

  pick.addEventListener('click', () => input.click());
  input.addEventListener('change', () => {
    const file = input.files?.[0];
    if (file) {
      // Or the first would go on uploading, and hold the rest up.
      drop();
      coming = uploads.add(file);
    }
    // So that picking the same file again is still a change.
    input.value = '';
    draw();
  });
  retry.addEventListener('click', () => {
    if (coming) uploads.retry(coming);
  });
  remove.addEventListener('click', () => {
    if (coming) {
      drop();
      cancelled();
    } else {
      set(null);
    }
    draw();
  });
  const stop = uploads.subscribe(draw);
  draw();

  return {
    draw,
    /** Calls off what is on its way, and draws what there is. */
    drop() {
      drop();
      draw();
    },
    unreadable,
    /** How the photo on its way is getting on; null if there is none. */
    waiting: (): Upload['state'] | null =>
      coming ? (uploads.get(coming)?.state ?? null) : null,
    stop,
  };
}
