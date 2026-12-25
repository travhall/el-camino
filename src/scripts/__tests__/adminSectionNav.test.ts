// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { init } from '../adminSectionNav';

/**
 * A 300px row of three 150px tabs: 450px of content. happy-dom does not lay
 * anything out, so the sizes are stubbed.
 */
function render(currentIndex: number) {
  document.body.innerHTML = `<ul data-section-tabs>${[0, 1, 2]
    .map(
      (i) =>
        `<li><a href="/p${i}"${i === currentIndex ? ' aria-current="page"' : ''}>Tab ${i}</a></li>`
    )
    .join('')}</ul>`;
  const row = document.querySelector<HTMLElement>('ul')!;
  let scroll = 0;
  Object.defineProperties(row, {
    clientWidth: { value: 300 },
    scrollWidth: { value: 450 },
    scrollLeft: {
      get: () => scroll,
      set: (value: number) => {
        scroll = Math.min(150, Math.max(0, value));
      },
    },
  });
  row.getBoundingClientRect = () => new DOMRect(0, 0, 300, 44);
  row.querySelectorAll('a').forEach((tab, i) => {
    tab.getBoundingClientRect = () => new DOMRect(i * 150 - scroll, 0, 150, 44);
  });
  return row;
}

const edges = (row: HTMLElement) => [
  row.hasAttribute('data-more-start'),
  row.hasAttribute('data-more-end'),
];

describe('admin section tabs', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('leaves the first tab where it is and fades only the far edge', () => {
    const row = render(0);
    init();
    expect(row.scrollLeft).toBe(0);
    expect(edges(row)).toEqual([false, true]);
  });

  it('scrolls an off-screen current tab into view', () => {
    const row = render(2);
    init();
    expect(row.scrollLeft).toBe(150);
    expect(edges(row)).toEqual([true, false]);
  });

  it('centres a tab in the middle, with more on both sides', () => {
    const row = render(1);
    init();
    expect(row.scrollLeft).toBe(75);
    expect(edges(row)).toEqual([true, true]);
  });

  it('moves the fade as the row is scrolled, until cleaned up', () => {
    const row = render(0);
    const stop = init();
    row.scrollLeft = 150;
    row.dispatchEvent(new Event('scroll'));
    expect(edges(row)).toEqual([true, false]);

    stop();
    row.scrollLeft = 0;
    row.dispatchEvent(new Event('scroll'));
    expect(edges(row)).toEqual([true, false]);
  });

  it('marks the edges when no tab is current', () => {
    const row = render(-1);
    init();
    expect(edges(row)).toEqual([false, true]);
  });

  it('does nothing on a page without tabs', () => {
    const listen = vi.spyOn(window, 'addEventListener');
    expect(() => init()()).not.toThrow();
    expect(listen).not.toHaveBeenCalled();
    listen.mockRestore();
  });
});
