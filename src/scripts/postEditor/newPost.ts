/**
 * "New post": buttons with `data-new-post`, and the copy kept after a conflict.
 * No editor code here, so the pages that only offer the button stay light.
 */
import type { PostContent } from '@/lib/posts/types';

export const POSTS_PAGE = '/admin/content/posts';

/** The new draft's id. Throws with words for the writer. */
export async function createDraft(content?: PostContent): Promise<string> {
  const response = await fetch('/api/admin/post-create', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(content ? { content } : {}),
  }).catch(() => {
    throw new Error('No connection. Try again.');
  });
  if (response.status === 401) {
    throw new Error('You are signed out. Sign in and try again.');
  }
  const body = await response.json().catch(() => null);
  if (response.ok && body?.id) return body.id as string;
  throw new Error(body?.message ?? 'That could not be saved. Try again.');
}

export function init(go = (url: string) => window.location.assign(url)): void {
  for (const button of document.querySelectorAll<HTMLButtonElement>(
    'button[data-new-post]'
  )) {
    // A page can offer the button twice (top bar and title row): each says
    // what went wrong beside itself.
    const error =
      button.parentElement?.querySelector<HTMLElement>(
        '[data-new-post-error]'
      ) ?? document.querySelector<HTMLElement>('[data-new-post-error]');
    // Stays off while the new page loads; on again if it is come back to.
    window.addEventListener('pageshow', () => (button.disabled = false));
    button.addEventListener('click', async () => {
      button.disabled = true;
      if (error) error.hidden = true;
      try {
        go(`${POSTS_PAGE}/${await createDraft()}`);
      } catch (failure) {
        button.disabled = false;
        if (error) {
          error.textContent = (failure as Error).message;
          error.hidden = false;
        }
      }
    });
  }
}
