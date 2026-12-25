// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { init, COPY_FEEDBACK_MS } from '../adminCopy';

const PAGE = `
  <div id="copy-status" role="status"></div>
  <button class="copy-btn" id="email" data-copy="ada@example.com">ada@example.com</button>
  <button class="copy-btn" id="plain">#AB12CD34</button>
  <button id="other">Not a copy button</button>`;

const $ = (id: string) => document.getElementById(id) as HTMLButtonElement;

describe('adminCopy', () => {
  let teardown: () => void;
  let writeText: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = PAGE;
    writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(window.navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    teardown = init();
  });
  afterEach(() => {
    teardown();
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  it('copies data-copy, says so, and puts the label back', async () => {
    $('email').click();
    await vi.advanceTimersByTimeAsync(0);

    expect(writeText).toHaveBeenCalledWith('ada@example.com');
    expect($('email').textContent).toBe('Copied!');
    expect(document.getElementById('copy-status')!.textContent).toBe(
      'Copied to clipboard'
    );

    await vi.advanceTimersByTimeAsync(COPY_FEEDBACK_MS);
    expect($('email').textContent).toBe('ada@example.com');
    expect(document.getElementById('copy-status')!.textContent).toBe('');
  });

  it('falls back to the button text when there is no data-copy', async () => {
    $('plain').click();
    await vi.advanceTimersByTimeAsync(0);
    expect(writeText).toHaveBeenCalledWith('#AB12CD34');
  });

  it('keeps the inner label element of a padded-out button', async () => {
    document.body.innerHTML = `<button class="copy-btn" id="pill" data-copy="AB12"><span data-copy-label>#AB12</span></button>`;
    $('pill').click();
    await vi.advanceTimersByTimeAsync(0);
    const label = $('pill').querySelector('[data-copy-label]')!;
    expect(label.textContent).toBe('Copied!');

    await vi.advanceTimersByTimeAsync(COPY_FEEDBACK_MS);
    expect(label.textContent).toBe('#AB12');
  });

  it('does not say "Copied!" when the clipboard refuses', async () => {
    writeText.mockRejectedValue(new Error('denied'));
    $('email').click();
    await vi.advanceTimersByTimeAsync(0);
    expect($('email').textContent).toBe('ada@example.com');
    expect(document.getElementById('copy-status')!.textContent).toBe(
      'Could not copy'
    );
  });

  it('ignores clicks elsewhere, and stops after teardown', async () => {
    $('other').click();
    await vi.advanceTimersByTimeAsync(0);
    expect(writeText).not.toHaveBeenCalled();

    teardown();
    $('email').click();
    await vi.advanceTimersByTimeAsync(0);
    expect(writeText).not.toHaveBeenCalled();
    teardown = () => {};
  });
});
