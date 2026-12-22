/**
 * The cover photo under "Post settings": set, replace, remove. A legal page has
 * none. The old cover stays until a new one has arrived.
 */
import type { Cover } from '@/lib/posts/types';
import { mediaPath } from '@/lib/posts/mediaPath';
import type { Upload, Uploads } from './photos';

export function createCover(
  root: HTMLElement,
  uploads: Uploads,
  get: () => Cover | null,
  set: (cover: Cover | null) => void,
  /** An upload was dropped, which nothing else would hear of. */
  cancelled: () => void
) {
  const holder = root.querySelector<HTMLElement>('[data-cover]');
  if (!holder) {
    return { draw: () => {}, waiting: () => null, stop: () => {} };
  }
  const find = <T extends HTMLElement = HTMLButtonElement>(selector: string) =>
    holder.querySelector<T>(selector)!;
  const image = find<HTMLImageElement>('[data-cover-image]');
  const status = find<HTMLElement>('[data-cover-status]');
  const signIn = find<HTMLAnchorElement>('[data-cover-sign-in]');
  const pick = find('[data-cover-pick]');
  const retry = find('[data-cover-retry]');
  const remove = find('[data-cover-remove]');
  const input = find<HTMLInputElement>('[data-cover-file]');
  /** The upload that is to be the cover. */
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
        : `Uploading the cover photo… ${Math.round(found.progress * 100)}%`;
    signIn.hidden = found?.error?.reason !== 'signed-out';
    retry.hidden = !failed || found!.error!.reason === 'unreadable';
    remove.hidden = !found && !cover;
    remove.textContent = found ? 'Cancel this photo' : 'Remove cover photo';
    pick.textContent = cover ? 'Replace cover photo' : 'Add a cover photo';
  }

  pick.addEventListener('click', () => input.click());
  input.addEventListener('change', () => {
    const file = input.files?.[0];
    if (file) coming = uploads.add(file);
    // So that picking the same file again is still a change.
    input.value = '';
    draw();
  });
  retry.addEventListener('click', () => {
    if (coming) uploads.retry(coming);
  });
  remove.addEventListener('click', () => {
    if (coming) {
      const dropped = coming;
      coming = null;
      uploads.cancel(dropped);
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
    /** How the cover on its way is getting on; null if there is none. */
    waiting: (): Upload['state'] | null =>
      coming ? (uploads.get(coming)?.state ?? null) : null,
    stop,
  };
}
