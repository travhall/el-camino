/**
 * Self-clearing flash banners (plan 245). Every `<Flash>` carries `data-flash`
 * and its tone; this one hoisted script replaces the per-page copies of the same
 * timer. A confirmation fades after a few seconds and the `?saved=1` style
 * parameter leaves the URL, so a reload or a shared link does not replay it. An
 * error (danger) never goes away by itself: it stays until the page is left.
 */

export const FLASH_DELAY_MS = 4000;
export const FLASH_FADE_MS = 500;

// The query parameters pages use to say "this just happened". `error` is not
// here on purpose: a danger flash stays, and so does its parameter.
export const FLASH_PARAMS = [
  'saved',
  'removed',
  'shipped',
  'shippedId',
  'dismissed',
  'undismissed',
  'tracking',
  'completed',
  'completedId',
  'restored',
  'trashed',
  'unpublished',
  'discarded',
  'unlisted',
  'sent',
] as const;

/** How long a flash of this tone stays, or `null` for "until the page is left". */
export function flashDelay(tone: string | undefined): number | null {
  return tone === 'danger' ? null : FLASH_DELAY_MS;
}

/** The URL without the flash parameters, or `null` if it had none. */
export function stripFlashParams(href: string): string | null {
  const url = new URL(href);
  let changed = false;
  for (const name of FLASH_PARAMS) {
    if (url.searchParams.has(name)) {
      url.searchParams.delete(name);
      changed = true;
    }
  }
  return changed ? url.toString() : null;
}

/** Wires every flash on the page, returns a teardown. */
export function init(doc: Document = document): () => void {
  const flashes = [...doc.querySelectorAll<HTMLElement>('[data-flash]')].filter(
    (el) => flashDelay(el.dataset.flash) !== null
  );
  if (flashes.length === 0) return () => {};

  const timers: ReturnType<typeof setTimeout>[] = [];

  timers.push(
    setTimeout(() => {
      for (const el of flashes) {
        el.style.transition = `opacity ${FLASH_FADE_MS}ms ease`;
        el.style.opacity = '0';
        timers.push(setTimeout(() => el.remove(), FLASH_FADE_MS));
      }
      const view = doc.defaultView;
      const clean = view ? stripFlashParams(view.location.href) : null;
      if (view && clean) view.history.replaceState(null, '', clean);
    }, FLASH_DELAY_MS)
  );

  return () => timers.forEach(clearTimeout);
}
