/**
 * The sections a post can be filed under, as the shop has set them. Pure: the
 * stored list is read and written in `sectionStore.ts`.
 *
 * A post keeps the slug it was filed under for good. Renaming changes only the
 * name, and removing a section in use points its slug at another one, so no
 * post, draft, old version or open editor has to be rewritten.
 */
import { createSlug } from '@/lib/square/slugUtils';
import { isBlank } from './publish';
import { SECTIONS, type PostRecord } from './types';

export interface Section {
  slug: string;
  name: string;
}

export interface Sections {
  /** In the order the editor offers them; never empty. New posts get the first. */
  list: Section[];
  /** Removed slugs, each with the slug in `list` that has its posts now. */
  moved: Record<string, string>;
}

/** What there is until the list is first changed. */
export const DEFAULT_SECTIONS: Sections = { list: [...SECTIONS], moved: {} };

export const MAX_SECTION_NAME = 40;

/** The public pages read a category of this name as a flag, not a section. */
const RESERVED = 'featured';

/** The section a stored slug stands for now. One nobody has is the first. */
export function sectionOf({ list, moved }: Sections, slug: string): Section {
  const now = moved[slug] ?? slug;
  return list.find((section) => section.slug === now) ?? list[0];
}

/**
 * How many posts each section has, drafts included, by slug. A post whose
 * unpublished changes file it elsewhere counts in both.
 */
export function countPosts(
  sections: Sections,
  records: PostRecord[]
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const { kind, trashedAt, draft, published } of records) {
    if (kind !== 'post' || trashedAt) continue;
    if (!published && isBlank(draft)) continue;
    const slugs = [draft, published].flatMap((content) =>
      content ? [sectionOf(sections, content.section).slug] : []
    );
    for (const slug of new Set(slugs)) counts[slug] = (counts[slug] ?? 0) + 1;
  }
  return counts;
}

export type Problem = 'name' | 'duplicate' | 'missing' | 'inuse' | 'last';
export type Change =
  { ok: true; sections: Sections } | { ok: false; problem: Problem };

const fail = (problem: Problem): Change => ({ ok: false, problem });

/** The name as it is kept, or what is wrong with it. `slug` is its own. */
function checkName({ list }: Sections, typed: string, slug?: string) {
  const name = typed.replace(/\s+/g, ' ').trim();
  const lower = name.toLowerCase();
  if (!createSlug(name) || name.length > MAX_SECTION_NAME) {
    return { problem: 'name' as const };
  }
  const taken = list.some(
    (one) => one.slug !== slug && one.name.toLowerCase() === lower
  );
  return taken || lower === RESERVED
    ? { problem: 'duplicate' as const }
    : { name };
}

export function addSection(sections: Sections, typed: string): Change {
  const { name, problem } = checkName(sections, typed);
  if (problem) return fail(problem);
  const { list, moved } = sections;
  // A removed section's slug still means the section its posts went to.
  const taken = new Set([
    RESERVED,
    ...list.map(({ slug }) => slug),
    ...Object.keys(moved),
  ]);
  const wanted = createSlug(name);
  let slug = wanted;
  for (let n = 2; taken.has(slug); n++) slug = `${wanted}-${n}`;
  return { ok: true, sections: { list: [...list, { slug, name }], moved } };
}

export function renameSection(
  sections: Sections,
  slug: string,
  typed: string
): Change {
  const { list, moved } = sections;
  if (!list.some((one) => one.slug === slug)) return fail('missing');
  const { name, problem } = checkName(sections, typed, slug);
  if (problem) return fail(problem);
  return {
    ok: true,
    sections: {
      list: list.map((one) => (one.slug === slug ? { slug, name } : one)),
      moved,
    },
  };
}

/** One place up or down. Past either end it stays where it is. */
export function moveSection(
  sections: Sections,
  slug: string,
  by: -1 | 1
): Change {
  const list = [...sections.list];
  const from = list.findIndex((one) => one.slug === slug);
  if (from < 0) return fail('missing');
  const to = from + by;
  if (list[to]) [list[from], list[to]] = [list[to], list[from]];
  return { ok: true, sections: { ...sections, list } };
}

/** `posts` is how many the section has; with any, `target` takes them. */
export function removeSection(
  sections: Sections,
  slug: string,
  posts: number,
  target: string
): Change {
  const list = sections.list.filter((one) => one.slug !== slug);
  if (list.length === sections.list.length) return fail('missing');
  if (!list.length) return fail('last');
  if (!posts) {
    // What was moved here is unused too, and its slugs are free again.
    const moved = Object.entries(sections.moved).filter(
      ([, to]) => to !== slug
    );
    return { ok: true, sections: { list, moved: Object.fromEntries(moved) } };
  }
  if (!list.some((one) => one.slug === target)) return fail('inuse');
  const moved = Object.entries(sections.moved).map(([from, to]) => [
    from,
    to === slug ? target : to,
  ]);
  return {
    ok: true,
    sections: { list, moved: { ...Object.fromEntries(moved), [slug]: target } },
  };
}
