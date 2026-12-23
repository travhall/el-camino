// @vitest-environment happy-dom
import { describe, it, expect, beforeAll, vi } from 'vitest';

describe('the video stand-in', () => {
  beforeAll(async () => {
    // Or happy-dom goes to YouTube for the player, and says so when told not to.
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { happyDOM } = window as unknown as {
      happyDOM: { settings: Record<string, boolean> };
    };
    happyDOM.settings.disableIframePageLoading = true;
    happyDOM.settings.handleDisabledFileLoadingAsSuccess = true;
    await import('../youtubeFacade');
  });

  it('becomes the player when its button is pressed', () => {
    document.body.innerHTML = `<div class="youtube-facade" data-videoid="abc123">
      <img alt="" /><button class="youtube-play-btn" data-videoid="abc123"><span></span></button>
    </div>`;

    document.querySelector('span')!.click();

    const frame = document.querySelector('iframe')!;
    expect(frame.getAttribute('src')).toBe(
      'https://www.youtube-nocookie.com/embed/abc123?autoplay=1'
    );
    expect(frame.title).toBe('YouTube video player');
    expect(document.querySelector('button')).toBeNull();
  });

  it('leaves every other click alone', () => {
    document.body.innerHTML = '<button>Buy</button>';

    document.querySelector('button')!.click();

    expect(document.querySelector('iframe')).toBeNull();
  });
});
