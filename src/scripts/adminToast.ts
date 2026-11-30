/**
 * One toast for the whole admin (plan 245), generalized from the back-in-stock
 * undo toast. The markup lives once in AdminLayout (`#admin-toast`); a page
 * imports `showToast` and passes a message and, optionally, one action:
 *
 *   showToast({ message: '3 subscribers removed', actionLabel: 'Undo',
 *               onAction: () => restore() });
 *
 * A second toast replaces the first. It clears itself after `durationMs`
 * (progress bar shows the time left), or on the close button; pressing the
 * action runs it once and closes the toast first, so a double press cannot run
 * it twice.
 */

export const TOAST_MS = 6000;
const FADE_MS = 200;

export interface ToastOptions {
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  durationMs?: number;
}

const IDS = {
  root: 'admin-toast',
  message: 'admin-toast-message',
  action: 'admin-toast-action',
  close: 'admin-toast-close',
  progress: 'admin-toast-progress',
} as const;

let current: { onAction?: () => void } | null = null;
let hideTimer: ReturnType<typeof setTimeout> | null = null;
let fadeTimer: ReturnType<typeof setTimeout> | null = null;

function parts(doc: Document) {
  const root = doc.getElementById(IDS.root);
  const message = doc.getElementById(IDS.message);
  const action = doc.getElementById(IDS.action);
  const progress = doc.getElementById(IDS.progress);
  if (!root || !message || !action || !progress) return null;
  return { root, message, action, progress };
}

function clearTimers() {
  if (hideTimer) clearTimeout(hideTimer);
  if (fadeTimer) clearTimeout(fadeTimer);
  hideTimer = null;
  fadeTimer = null;
}

export function showToast(
  options: ToastOptions,
  doc: Document = document
): void {
  const el = parts(doc);
  if (!el) return;
  const { message, actionLabel, onAction, durationMs = TOAST_MS } = options;

  clearTimers();
  current = { onAction };

  el.message.textContent = message;
  el.action.textContent = actionLabel ?? '';
  el.action.style.display = actionLabel && onAction ? '' : 'none';

  el.root.style.display = 'flex';
  el.progress.style.transition = 'none';
  el.progress.style.width = '100%';
  // Commit the starting state so the transitions below actually run.
  void el.root.offsetHeight;
  el.root.style.opacity = '1';
  el.progress.style.transition = `width ${durationMs}ms linear`;
  el.progress.style.width = '0%';

  hideTimer = setTimeout(() => dismissToast(doc), durationMs);
}

export function dismissToast(doc: Document = document): void {
  const el = parts(doc);
  clearTimers();
  current = null;
  if (!el) return;
  el.root.style.opacity = '0';
  fadeTimer = setTimeout(() => {
    el.root.style.display = 'none';
  }, FADE_MS);
}

/** Wires the action and close buttons in the layout, returns a teardown. */
export function init(doc: Document = document): () => void {
  const action = doc.getElementById(IDS.action);
  const close = doc.getElementById(IDS.close);
  if (!action || !close) return () => {};

  const onAction = () => {
    const run = current?.onAction;
    dismissToast(doc);
    run?.();
  };
  const onClose = () => dismissToast(doc);

  action.addEventListener('click', onAction);
  close.addEventListener('click', onClose);

  return () => {
    action.removeEventListener('click', onAction);
    close.removeEventListener('click', onClose);
    clearTimers();
    current = null;
  };
}
