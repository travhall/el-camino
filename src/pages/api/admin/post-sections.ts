// src/pages/api/admin/post-sections.ts
// Auth-gated endpoint that changes the sections a post can be filed under. No
// post is rewritten: see src/lib/posts/sections.ts.

import type { APIRoute } from 'astro';
import { unauthenticatedResult } from '@/lib/admin/actionResponse';
import { recordActivity } from '@/lib/admin/activityLog';
import { isAdminAuthenticated, parseAdminFormData } from '@/lib/admin/auth';
import { purgePosts } from '@/lib/cache/cdnPurge';
import {
  addSection,
  countPosts,
  moveSection,
  removeSection,
  renameSection,
  sectionOf,
  type Change,
} from '@/lib/posts/sections';
import { readSections, saveSections } from '@/lib/posts/sectionStore';
import { listPosts } from '@/lib/posts/store';

const PAGE = '/admin/content/sections';

export const POST: APIRoute = async ({ request, cookies, redirect }) => {
  if (!isAdminAuthenticated(request, cookies)) {
    return unauthenticatedResult(
      request,
      redirect,
      `/admin/login?from=${PAGE}`
    );
  }

  const form = await parseAdminFormData(request);
  if (!form) return new Response('Invalid form data', { status: 400 });
  const field = (name: string) => String(form.get(name) ?? '');
  const action = field('action');
  const slug = field('slug');

  try {
    const before = await readSections();
    const old = before.list.find((one) => one.slug === slug)?.name;
    let change: Change;
    let summary: (after: typeof before) => string;

    if (action === 'add') {
      change = addSection(before, field('name'));
      summary = ({ list }) => `Added the post section ${list.at(-1)!.name}`;
    } else if (action === 'rename') {
      change = renameSection(before, slug, field('name'));
      summary = (after) =>
        `Renamed the post section ${old} to ${sectionOf(after, slug).name}`;
    } else if (action === 'up' || action === 'down') {
      change = moveSection(before, slug, action === 'up' ? -1 : 1);
      summary = () => `Moved the post section ${old} ${action}`;
    } else if (action === 'remove') {
      // Counted now: the page may be older than the newest post.
      const posts = countPosts(before, await listPosts())[slug] ?? 0;
      change = removeSection(before, slug, posts, field('target'));
      summary = (after) =>
        posts
          ? `Removed the post section ${old} and moved its posts to ${sectionOf(after, slug).name}`
          : `Removed the post section ${old}`;
    } else {
      return new Response('Unknown action', { status: 400 });
    }

    if (!change.ok) return redirect(`${PAGE}?error=${change.problem}`);
    await saveSections(change.sections);
    await purgePosts();
    await recordActivity(cookies, {
      action: `post.section-${action}`,
      page: 'sections',
      summary: summary(change.sections),
    });
    return redirect(`${PAGE}?saved=${action}`);
  } catch (error) {
    console.error('[posts] Could not change the sections:', error);
    return redirect(`${PAGE}?error=store`);
  }
};
