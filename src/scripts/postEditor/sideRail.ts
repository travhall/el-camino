/**
 * From 1024px the editor's controls (`data-rail`: the Publish row, the cover,
 * the settings and the actions) stand in a column beside the text. Narrower,
 * they are where the page drew them. Moving the elements, not only their look,
 * keeps the keyboard's order the same as the eye's.
 */
const WIDE = '(min-width: 1024px)';

export function init(media = window.matchMedia(WIDE)): void {
  const rail = document.querySelector<HTMLElement>('[data-editor-rail]');
  if (!rail) return;
  const parts = [...document.querySelectorAll<HTMLElement>('[data-rail]')].map(
    (part) => {
      // Where it came from, to go back to.
      const home = document.createComment('rail');
      part.before(home);
      return { part, home };
    }
  );
  const place = () => {
    for (const { part, home } of parts) {
      if (media.matches) rail.append(part);
      else home.after(part);
    }
  };
  media.addEventListener('change', place);
  place();
}
