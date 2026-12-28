/**
 * The desktop column ends at the bottom of the window, both before the page is
 * scrolled and once it is stuck under the chips row.
 *
 * Also records the header's height, which the stuck bar sits under. Every
 * listing runs this, so News does not depend on the shop's filter scripts for
 * it and fall back to a guess that leaves a gap.
 */
export function fitRail(): void {
  const rail = document.querySelector<HTMLElement>('[data-rail]');
  if (!rail) return;
  const header =
    document.getElementById('site-header')?.getBoundingClientRect().height ?? 0;
  if (header) {
    document.documentElement.style.setProperty(
      '--header-height',
      `${header}px`
    );
  }
  if (!window.matchMedia('(min-width: 1024px)').matches) {
    rail.style.top = '';
    rail.style.maxHeight = '';
    return;
  }
  const toolbar =
    document.querySelector<HTMLElement>('[data-toolbar]')?.offsetHeight ?? 0;
  const top = header + toolbar;
  rail.style.top = `${top}px`;
  rail.style.maxHeight = `${window.innerHeight - Math.max(top, rail.getBoundingClientRect().top) - 4}px`;
}
