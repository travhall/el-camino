// A page reached by a link is shown while the old one is still fading out (and,
// on a phone, while the menu is sliding away). The incoming page is marked so the
// card entrance waits for that (see styles/animations/card-entrance.css); a
// first load is not marked and does not wait.

const MARK = 'data-arrived';
// Longer than the longest wait plus entrance, so clearing it moves nothing
const CLEAR_AFTER_MS = 2000;

export function waitOnArrival(): void {
  document.addEventListener('astro:before-swap', (event) => {
    const { newDocument } = event as Event & { newDocument: Document };
    newDocument.documentElement.setAttribute(MARK, '');
  });

  document.addEventListener('astro:after-swap', () => {
    setTimeout(
      () => document.documentElement.removeAttribute(MARK),
      CLEAR_AFTER_MS
    );
  });
}
