/**
 * What the post action routes share (plan 259). Each route checks the session
 * and writes its own activity line; this is the rest.
 */
import { actionResult } from '@/lib/admin/actionResponse';
import { parseAdminFormData } from '@/lib/admin/auth';
import { getPost, rebuildIndex, type Stored } from './store';
import type { PostContent, PostRecord } from './types';

export const POSTS_PAGE = '/admin/content/posts';
export const POSTS_LOGIN = `/admin/login?from=${POSTS_PAGE}`;

/** Only for an id the store has answered to. */
export const editorPage = (id: string) => `${POSTS_PAGE}/${id}`;

export const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

/** An empty body is `{}`; null for anything that is not a JSON object. */
export async function readJson(
  request: Request
): Promise<Record<string, unknown> | null> {
  try {
    const body: unknown = JSON.parse((await request.text()) || '{}');
    return typeof body === 'object' && body !== null && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export const STORE_DOWN = 'That could not be saved. Try again.';

/** A post's title as an activity line says it. */
export const named = ({ title }: PostContent) =>
  title.trim() ? `"${title.trim()}"` : 'an untitled post';

/** A second try at an index write that failed. False: listings are behind. */
export async function reindexed(indexed: boolean): Promise<boolean> {
  if (indexed) return true;
  try {
    await rebuildIndex();
    return true;
  } catch (error) {
    console.error('[posts] Could not rebuild the post list:', error);
    return false;
  }
}

type Reply = (
  status: number,
  location: string,
  body: { ok: boolean; message?: string } & Record<string, unknown>
) => Response;

export interface PostAction {
  post: PostRecord;
  etag: string;
  form: FormData;
  /** JSON for the editor's `fetch`, a redirect for a plain form. */
  reply: Reply;
  /** The answer when the store would not make the change. */
  refuse: (reason: 'conflict' | 'missing', missing?: string) => Response;
}

/**
 * A form post naming a post by `id` and the `etag` the page was drawn with.
 * `run` gets the record only while it is still that one. `done` may answer for
 * a record that has moved on: null if what was asked has not happened.
 */
export async function postAction(
  request: Request,
  redirect: (location: string) => Response,
  run: (action: PostAction) => Promise<Response>,
  done?: (
    found: Stored,
    form: FormData,
    reply: Reply
  ) => Promise<Response> | null
): Promise<Response> {
  const reply: Reply = (status, location, body) =>
    actionResult(request, redirect, location, status, body);
  const gone = (message = 'That post is not there any more.') =>
    reply(404, `${POSTS_PAGE}?error=missing`, {
      ok: false,
      reason: 'missing',
      message,
    });

  const form = (await parseAdminFormData(request)) ?? new FormData();
  const id = String(form.get('id') ?? '');
  const etag = String(form.get('etag') ?? '');
  try {
    const found = await getPost(id);
    if (!found) return gone();

    const refuse: PostAction['refuse'] = (reason, missing) =>
      reason === 'missing'
        ? gone(missing)
        : reply(409, `${editorPage(id)}?error=conflict`, {
            ok: false,
            reason,
            message: 'This post changed somewhere else. Reload the page.',
          });
    if (found.etag !== etag) {
      return (await done?.(found, form, reply)) ?? refuse('conflict');
    }

    return await run({ post: found.post, etag, form, reply, refuse });
  } catch (error) {
    console.error(`[posts] An action on "${id}" failed:`, error);
    return reply(503, `${POSTS_PAGE}?error=store`, {
      ok: false,
      message: STORE_DOWN,
    });
  }
}
