/**
 * The style guide's three parts, its click-to-copy and its demos. Without this
 * script every part is on the page, one under the other.
 */
import { showNotification } from '@/lib/events';

type ToastType = Parameters<typeof showNotification>[1];

/** Shows the part that holds `hash`, and scrolls to it if it is further in. */
function showView(hash: string): void {
  const views = [...document.querySelectorAll<HTMLElement>('[data-view]')];
  const target = hash ? document.getElementById(hash) : null;
  const shown = views.find((view) => view.contains(target)) ?? views[0];
  if (!shown) return;
  for (const view of views) view.hidden = view !== shown;
  for (const link of document.querySelectorAll('[data-view-link]')) {
    const current = link.getAttribute('data-view-link') === shown.id;
    if (current) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  if (target && target !== shown) target.scrollIntoView();
  else window.scrollTo(0, 0);
}

let hideCopied: ReturnType<typeof setTimeout> | undefined;

async function copy(text: string): Promise<void> {
  const note = document.querySelector<HTMLElement>('[data-copied]');
  if (!note) return;
  let said = `Copied ${text}`;
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    said = `Could not copy ${text}`;
  }
  note.textContent = said;
  note.classList.remove('hidden');
  clearTimeout(hideCopied);
  hideCopied = setTimeout(() => note.classList.add('hidden'), 2000);
}

function replay(): void {
  for (const card of document.querySelectorAll<HTMLElement>(
    '[data-wave] > *'
  )) {
    card.classList.remove('article-card-wrapper');
    void card.offsetWidth; // restart the animation
    card.classList.add('article-card-wrapper');
  }
}

export function init(): void {
  showView(location.hash.slice(1));
  window.addEventListener('hashchange', () => showView(location.hash.slice(1)));

  // Examples can be hovered and focused, but they lead nowhere
  for (const dead of document.querySelectorAll('[data-dead]')) {
    dead.addEventListener(
      'click',
      (event) => {
        event.preventDefault();
        event.stopPropagation();
      },
      true
    );
  }

  document.addEventListener('click', (event) => {
    const el = (event.target as Element).closest<HTMLElement>(
      '[data-copy], [data-replay], [data-toast]'
    );
    if (!el) return;
    if (el.dataset.copy) void copy(el.dataset.copy);
    else if (el.dataset.toast)
      showNotification(
        `This is a ${el.dataset.toast} message.`,
        el.dataset.toast as ToastType
      );
    else replay();
  });
}
