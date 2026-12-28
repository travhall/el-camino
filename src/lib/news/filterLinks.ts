/** What the News filters offer, and the addresses that take a choice off. */
import type { NewsFilterOptions } from '@/lib/wordpress/types';

export const PUBLISHED = [
  { value: '', label: 'Any time' },
  { value: 'week', label: 'Past week' },
  { value: 'month', label: 'Past month' },
  { value: 'year', label: 'Past year' },
];

export const NEWS_SORTS = [
  { key: 'newest', label: 'Most recent' },
  { key: 'oldest', label: 'Oldest first' },
  { key: 'alphabetical', label: 'A-Z' },
  { key: 'alphabetical-desc', label: 'Z-A' },
];

/** /news without these choices, back on the first page. */
export function newsHref(
  current: URLSearchParams,
  drop: { name: string; value?: string }[]
): string {
  const kept = new URLSearchParams();
  current.forEach((value, name) => {
    const gone = drop.some(
      (d) => d.name === name && (d.value === undefined || d.value === value)
    );
    if (name !== 'page' && !gone) kept.append(name, value);
  });
  const query = kept.toString();
  return query ? `/news?${query}` : '/news';
}

/** One chip for each picked category, tag and date range. */
export function newsChips(
  current: URLSearchParams,
  options: Pick<NewsFilterOptions, 'categories' | 'tags'>
): { label: string; href: string }[] {
  const picked = (name: 'categories' | 'tags') =>
    current.getAll(name).map((slug) => ({
      label: options[name].find((o) => o.slug === slug)?.name ?? slug,
      href: newsHref(current, [{ name, value: slug }]),
    }));
  const range = current.get('dateRange');
  const published = PUBLISHED.find((p) => p.value && p.value === range);

  return [
    ...picked('categories'),
    ...picked('tags'),
    ...(published
      ? [
          {
            label: published.label,
            href: newsHref(current, [{ name: 'dateRange' }]),
          },
        ]
      : []),
  ];
}
