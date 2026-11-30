// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  init,
  flashDelay,
  stripFlashParams,
  FLASH_DELAY_MS,
  FLASH_FADE_MS,
} from '../adminFlash';

describe('flashDelay', () => {
  it('lets an error stay until the page is left', () => {
    expect(flashDelay('danger')).toBeNull();
  });

  it('clears every other tone after the same delay', () => {
    for (const tone of ['success', 'info', 'warning', 'neutral', undefined]) {
      expect(flashDelay(tone), String(tone)).toBe(FLASH_DELAY_MS);
    }
  });
});

describe('stripFlashParams', () => {
  it('removes the just-happened parameters and keeps the rest', () => {
    expect(
      stripFlashParams(
        'http://x.test/admin/a?saved=1&tab=2&removed=holiday#top'
      )
    ).toBe('http://x.test/admin/a?tab=2#top');
  });

  it('returns null when there is nothing to remove', () => {
    expect(stripFlashParams('http://x.test/admin/a?tab=2')).toBeNull();
    expect(stripFlashParams('http://x.test/admin/a')).toBeNull();
  });

  it('keeps error, so a persistent error survives a reload', () => {
    expect(
      stripFlashParams('http://x.test/admin/a?error=duplicate')
    ).toBeNull();
    expect(
      stripFlashParams('http://x.test/admin/a?error=duplicate&saved=1')
    ).toBe('http://x.test/admin/a?error=duplicate');
  });
});

describe('adminFlash init', () => {
  let teardown: () => void;

  beforeEach(() => {
    vi.useFakeTimers();
    teardown = () => {};
    window.history.replaceState(null, '', '/admin/settings/hours?saved=1&x=2');
  });
  afterEach(() => {
    teardown();
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  it('fades a confirmation, removes it, and cleans the URL', () => {
    document.body.innerHTML =
      '<div data-flash="success" id="ok">Saved</div><main></main>';
    teardown = init();

    vi.advanceTimersByTime(FLASH_DELAY_MS - 1);
    expect(document.getElementById('ok')).not.toBeNull();
    expect(window.location.search).toBe('?saved=1&x=2');

    vi.advanceTimersByTime(1);
    expect(document.getElementById('ok')?.style.opacity).toBe('0');

    vi.advanceTimersByTime(FLASH_FADE_MS);
    expect(document.getElementById('ok')).toBeNull();
    expect(window.location.search).toBe('?x=2');
  });

  it('never removes an error, and leaves its parameter alone', () => {
    window.history.replaceState(
      null,
      '',
      '/admin/settings/social?error=duplicate'
    );
    document.body.innerHTML = '<div data-flash="danger" id="bad">No</div>';
    teardown = init();

    vi.advanceTimersByTime(FLASH_DELAY_MS * 5);
    expect(document.getElementById('bad')).not.toBeNull();
    expect(window.location.search).toBe('?error=duplicate');
  });

  it('clears the confirmations on a page that also shows an error', () => {
    document.body.innerHTML =
      '<div data-flash="success" id="ok">Saved</div><div data-flash="danger" id="bad">No</div>';
    teardown = init();

    vi.advanceTimersByTime(FLASH_DELAY_MS + FLASH_FADE_MS);
    expect(document.getElementById('ok')).toBeNull();
    expect(document.getElementById('bad')).not.toBeNull();
  });

  it('does nothing on a page without flashes', () => {
    document.body.innerHTML = '<p>nothing</p>';
    teardown = init();
    vi.advanceTimersByTime(FLASH_DELAY_MS * 2);
    expect(window.location.search).toBe('?saved=1&x=2');
  });

  it('stops its timers on teardown', () => {
    document.body.innerHTML = '<div data-flash="success" id="ok">Saved</div>';
    init()();
    vi.advanceTimersByTime(FLASH_DELAY_MS * 2);
    expect(document.getElementById('ok')).not.toBeNull();
  });
});
