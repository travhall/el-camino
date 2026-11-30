// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { init, showToast, dismissToast, TOAST_MS } from '../adminToast';

const MARKUP = `
  <div id="admin-toast" role="status" style="display:none;opacity:0">
    <span id="admin-toast-message"></span>
    <button id="admin-toast-action" type="button"></button>
    <button id="admin-toast-close" type="button"></button>
    <div id="admin-toast-progress"></div>
  </div>`;

const $ = (id: string) => document.getElementById(id) as HTMLElement;

describe('adminToast', () => {
  let teardown: () => void;

  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = MARKUP;
    teardown = init();
  });
  afterEach(() => {
    teardown();
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  it('shows the message and the action', () => {
    showToast({
      message: '3 removed',
      actionLabel: 'Undo',
      onAction: () => {},
    });
    expect($('admin-toast').style.display).toBe('flex');
    expect($('admin-toast').style.opacity).toBe('1');
    expect($('admin-toast-message').textContent).toBe('3 removed');
    expect($('admin-toast-action').textContent).toBe('Undo');
    expect($('admin-toast-action').style.display).not.toBe('none');
  });

  it('hides the action button when there is no action', () => {
    showToast({ message: 'Done' });
    expect($('admin-toast-action').style.display).toBe('none');
    showToast({ message: 'Label but nothing to run', actionLabel: 'Undo' });
    expect($('admin-toast-action').style.display).toBe('none');
  });

  it('clears itself after the duration', () => {
    showToast({ message: 'Done' });
    vi.advanceTimersByTime(TOAST_MS - 1);
    expect($('admin-toast').style.opacity).toBe('1');
    vi.advanceTimersByTime(1);
    expect($('admin-toast').style.opacity).toBe('0');
    vi.advanceTimersByTime(300);
    expect($('admin-toast').style.display).toBe('none');
  });

  it('honors a custom duration and runs the progress bar for it', () => {
    showToast({ message: 'Quick', durationMs: 1000 });
    expect($('admin-toast-progress').style.transition).toContain('1000ms');
    expect($('admin-toast-progress').style.width).toBe('0%');
    vi.advanceTimersByTime(1000);
    expect($('admin-toast').style.opacity).toBe('0');
  });

  it('runs the action once, closes the toast first, and ignores a second press', () => {
    const calls: string[] = [];
    showToast({
      message: 'Removed',
      actionLabel: 'Undo',
      onAction: () =>
        calls.push(`undo while opacity=${$('admin-toast').style.opacity}`),
    });
    $('admin-toast-action').click();
    $('admin-toast-action').click();
    expect(calls).toEqual(['undo while opacity=0']);
  });

  it('closes on the close button without running the action', () => {
    const onAction = vi.fn();
    showToast({ message: 'Removed', actionLabel: 'Undo', onAction });
    $('admin-toast-close').click();
    expect($('admin-toast').style.opacity).toBe('0');
    expect(onAction).not.toHaveBeenCalled();
  });

  it('replaces an earlier toast and restarts the timer', () => {
    const first = vi.fn();
    const second = vi.fn();
    showToast({ message: 'One', actionLabel: 'Undo', onAction: first });
    vi.advanceTimersByTime(TOAST_MS - 100);
    showToast({ message: 'Two', actionLabel: 'Undo', onAction: second });
    vi.advanceTimersByTime(200);
    expect($('admin-toast').style.opacity).toBe('1');
    expect($('admin-toast-message').textContent).toBe('Two');
    $('admin-toast-action').click();
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledOnce();
  });

  it('dismissToast also drops a pending action', () => {
    const onAction = vi.fn();
    showToast({ message: 'Removed', actionLabel: 'Undo', onAction });
    dismissToast();
    $('admin-toast-action').click();
    expect(onAction).not.toHaveBeenCalled();
  });

  it('is a no-op on a page without the toast markup', () => {
    document.body.innerHTML = '<p>none</p>';
    expect(() => showToast({ message: 'x' })).not.toThrow();
    expect(() => dismissToast()).not.toThrow();
    expect(() => init()()).not.toThrow();
  });
});
