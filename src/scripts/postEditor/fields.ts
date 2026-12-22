/**
 * Everything about a post but its body: the title and "Post settings". A legal
 * page draws only the title, so what is not on the page stays as it was.
 */
import type { PostContent, PostDoc, Tag } from '@/lib/posts/types';

export type Fields = Omit<PostContent, 'doc'>;

const MAX_TAGS = 50;
const MAX_TAG_NAME = 100;
/** The tag the "Event" box stands for. */
const EVENT = 'event';

const fieldsOf = (content: PostContent): Fields => {
  const fields: Fields & { doc?: PostDoc } = { ...content };
  delete fields.doc;
  return fields;
};

const slugOf = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}_]+/gu, '-')
    .replace(/^-|-$/g, '');

/** What to say of tags that could not be added, or nothing. */
const notAdded = (names: string[], why: string) =>
  names.length
    ? `${names.map((name) => `“${name}”`).join(', ')} ${names.length > 1 ? 'were' : 'was'} not added: ${why}.`
    : '';

export function createFields(
  root: HTMLElement,
  initial: PostContent,
  onChange: () => void,
  onTitleEnter: () => void,
  say: (words: string) => void
) {
  let values = fieldsOf(initial);

  const find = <T extends Element = HTMLInputElement>(selector: string) =>
    root.querySelector<T & HTMLElement>(selector);
  const title = find<HTMLTextAreaElement>('[data-field="title"]');
  const summary = find<HTMLTextAreaElement>('[data-field="summary"]');
  const section = find<HTMLSelectElement>('[data-field="section"]');
  const event = find('[data-field="event"]');
  const featured = find('[data-field="featured"]');
  const tagList = find<HTMLElement>('[data-tag-list]');
  const tagInput = find('[data-tag-input]');

  /** Tags already in use, so that one typed again keeps its address. */
  const known = new Map<string, Tag>();
  for (const option of root.querySelectorAll<HTMLOptionElement>(
    'datalist option'
  )) {
    const slug = option.dataset.slug;
    if (slug) {
      known.set(option.value.toLowerCase(), { name: option.value, slug });
    }
  }

  function set(change: Partial<Fields>) {
    values = { ...values, ...change };
    onChange();
  }

  function drawTags() {
    if (!tagList) return;
    tagList.replaceChildren(
      ...values.tags
        .filter((tag) => tag.slug !== EVENT)
        .map((tag) => {
          const item = document.createElement('li');
          const remove = document.createElement('button');
          remove.type = 'button';
          remove.className = 'post-editor-tag';
          remove.textContent = `${tag.name} ✕`;
          remove.setAttribute('aria-label', `Remove tag ${tag.name}`);
          remove.addEventListener('click', () => {
            set({ tags: values.tags.filter((other) => other !== tag) });
            drawTags();
          });
          item.append(remove);
          return item;
        })
    );
  }

  /**
   * Adds what is in the tag box, several if typed with commas. Answers with
   * what to say of any it could not add.
   */
  function addTags(): string {
    if (!tagInput?.value.trim()) return '';
    const tags = [...values.tags];
    let isEvent = values.event;
    const wordless: string[] = [];
    const over: string[] = [];
    for (const typed of tagInput.value.split(',')) {
      const name = typed.trim().slice(0, MAX_TAG_NAME);
      if (!name) continue;
      const tag = known.get(name.toLowerCase()) ?? {
        name,
        slug: slugOf(name),
      };
      if (tag.slug === EVENT) isEvent = true;
      else if (!tag.slug) wordless.push(name);
      else if (tags.some((other) => other.slug === tag.slug)) continue;
      else if (tags.length >= MAX_TAGS) over.push(name);
      else tags.push(tag);
    }
    tagInput.value = '';
    if (event) event.checked = isEvent;
    set({ tags, event: isEvent });
    drawTags();
    return [
      notAdded(wordless, 'a tag needs a letter or a number'),
      notAdded(over, `a post can have ${MAX_TAGS} tags`),
    ]
      .filter(Boolean)
      .join(' ');
  }
  function commit() {
    const refused = addTags();
    if (refused) say(refused);
  }

  title?.addEventListener('input', () =>
    set({ title: title.value.replace(/[\r\n]+/g, ' ') })
  );
  title?.addEventListener('keydown', (key) => {
    if (key.key !== 'Enter') return;
    key.preventDefault();
    onTitleEnter();
  });
  summary?.addEventListener('input', () => set({ summary: summary.value }));
  section?.addEventListener('change', () =>
    set({ section: section.value as Fields['section'] })
  );
  event?.addEventListener('change', () => set({ event: event.checked }));
  featured?.addEventListener('change', () =>
    set({ featured: featured.checked })
  );
  // Picking a suggestion, or leaving the box, adds what is in it.
  tagInput?.addEventListener('change', commit);
  tagInput?.addEventListener('keydown', (key) => {
    if (key.key !== 'Enter') return;
    key.preventDefault();
    commit();
  });
  find('[data-tag-add]')?.addEventListener('click', commit);
  drawTags();

  return {
    /** For moments that may not take the focus out of the tag box. */
    commitTags: addTags,
    read: (): Fields => ({
      ...values,
      tags: values.event
        ? values.tags
        : values.tags.filter((tag) => tag.slug !== EVENT),
    }),
    setCover: (cover: Fields['cover']) => set({ cover }),
    /** An event went into the post: tick "Event", so the News filter finds it. */
    tickEvent() {
      if (!event) return;
      event.checked = true;
      set({ event: true });
    },
    /** Put other values on the page, without counting it as typing. */
    write(content: PostContent) {
      const next = fieldsOf(content);
      values = next;
      if (title) title.value = next.title;
      if (summary) summary.value = next.summary;
      if (section) section.value = next.section;
      if (event) event.checked = next.event;
      if (featured) featured.checked = next.featured;
      drawTags();
    },
  };
}
