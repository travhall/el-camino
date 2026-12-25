/**
 * The announcement banner page (plan 248): a counter, a live preview, and a line
 * that says whether the banner is actually showing on the site right now, all
 * following the form as Tyler types. The same rule the server page uses
 * (`bannerStatus`), so what he sees while typing is what he gets once saved.
 *
 * Hoisted module, no inline script (see the CSP note in CLAUDE.md).
 */
import { bannerError, bannerStatus } from '@/lib/admin/storefront';

export const MAX_BANNER_CHARS = 200;

const STATE_CLASSES = {
  live: 'text-(--status-success-text)',
  expired: 'text-(--status-warning-text)',
  off: 'text-(--content-meta)',
} as const;

export function init(doc: Document = document): () => void {
  const text = doc.getElementById('banner-text') as HTMLTextAreaElement | null;
  const active = doc.getElementById('banner-active') as HTMLInputElement | null;
  const expires = doc.getElementById(
    'banner-expires'
  ) as HTMLInputElement | null;
  const count = doc.getElementById('banner-count');
  const state = doc.getElementById('banner-state');
  const preview = doc.getElementById('banner-preview');
  const previewText = doc.getElementById('banner-preview-text');
  if (!text || !active || !expires || !state) return () => {};

  const today = state.dataset.today ?? '';

  const update = () => {
    const message = text.value;
    if (count) {
      count.textContent = `${message.length} / ${MAX_BANNER_CHARS}`;
      count.classList.toggle(
        'text-(--status-warning-text)',
        message.length >= MAX_BANNER_CHARS - 20
      );
    }

    const status = bannerStatus(
      {
        text: message,
        active: active.checked,
        expiresAt: expires.value || null,
      },
      today
    );
    // The browser stops the save; the server refuses it too
    text.setCustomValidity(
      bannerError({ text: message, active: active.checked }) ?? ''
    );

    state.textContent = status.label;
    state.className = `text-sm font-semibold ${STATE_CLASSES[status.state]}`;

    // Nothing to preview without a message
    const hasText = message.trim() !== '';
    preview?.classList.toggle('hidden', !hasText);
    if (previewText) previewText.textContent = message.trim();
  };

  const targets = [text, active, expires];
  for (const el of targets) {
    el.addEventListener('input', update);
    el.addEventListener('change', update);
  }
  update();

  return () => {
    for (const el of targets) {
      el.removeEventListener('input', update);
      el.removeEventListener('change', update);
    }
  };
}
