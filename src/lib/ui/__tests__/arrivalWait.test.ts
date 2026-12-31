/**
 * Cards must not play underneath the page change (or a closing phone menu).
 *
 * @vitest-environment happy-dom
 */
import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest';
import { waitOnArrival } from '@/lib/ui/arrivalWait';

describe('waitOnArrival', () => {
  beforeAll(() => waitOnArrival());
  afterEach(() => vi.useRealTimers());

  it('marks a page reached by a link, before it is shown', () => {
    const newDocument = document.implementation.createHTMLDocument('next');

    document.dispatchEvent(
      Object.assign(new Event('astro:before-swap'), { newDocument })
    );

    expect(newDocument.documentElement.hasAttribute('data-arrived')).toBe(true);
  });

  it('clears the mark once the entrance is over, so scrolling is not held back', () => {
    vi.useFakeTimers();
    document.documentElement.setAttribute('data-arrived', '');
    document.dispatchEvent(new Event('astro:after-swap'));

    vi.advanceTimersByTime(2000);

    expect(document.documentElement.hasAttribute('data-arrived')).toBe(false);
  });
});
