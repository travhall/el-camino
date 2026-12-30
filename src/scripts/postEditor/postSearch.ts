/**
 * What narrows and orders the Posts list without loading it again: the search
 * box, the section menu, the sort menu and the "needs a fix" button. Rows are
 * hidden with a class, so that rows hidden for other reasons stay hidden.
 */
const byText = (a: string, b: string) => a.localeCompare(b);

/** `b` before `a` for the newest first; no date goes last. */
const ORDERS: Record<string, (a: DOMStringMap, b: DOMStringMap) => number> = {
  edited: (a, b) => byText(b.edited ?? '', a.edited ?? ''),
  event: (a, b) => byText(a.event || '9', b.event || '9'),
  title: (a, b) => byText(a.title ?? '', b.title ?? ''),
};

/** The menus' choices, kept while the tabs, which are links, are changed. */
const KEPT = 'posts-list:';

function keep(name: string, menu: HTMLSelectElement | null) {
  if (!menu) return;
  try {
    const kept = sessionStorage.getItem(KEPT + name);
    // A section may not be in this tab: the menu then stays as it was.
    if (kept && [...menu.options].some((option) => option.value === kept)) {
      menu.value = kept;
    }
    menu.addEventListener('change', () =>
      sessionStorage.setItem(KEPT + name, menu.value)
    );
  } catch {
    // Storage can be refused: the choices then last as long as the page.
  }
}

export function init(): void {
  const find = <T extends Element>(name: string) =>
    document.querySelector<T>(`[data-post-${name}]`);
  const box = find<HTMLInputElement>('search');
  if (!box) return;
  const section = find<HTMLSelectElement>('section');
  const sort = find<HTMLSelectElement>('sort');
  const fix = find<HTMLButtonElement>('fix');
  const rows = [...document.querySelectorAll<HTMLElement>('[data-search]')];
  const groups = new Set(rows.map((row) => row.closest('section')!));
  // As the server drew them, which is what the first sort choice goes back to.
  const lists = [...new Set(rows.map((row) => row.parentElement!))].map(
    (list) => ({ list, drawn: [...list.children] as HTMLElement[] })
  );
  const none = document.querySelector<HTMLElement>('[data-no-match]');

  const look = () => {
    const words = box.value.toLowerCase().split(/\s+/).filter(Boolean);
    const only = fix?.getAttribute('aria-pressed') === 'true';
    const chosen = section?.value ?? '';
    for (const row of rows) {
      const found =
        words.every((word) => row.dataset.search!.includes(word)) &&
        (!chosen || row.dataset.section === chosen) &&
        (!only || row.hasAttribute('data-needs'));
      row.classList.toggle('hidden', !found);
    }
    const narrowed = words.length > 0 || Boolean(chosen) || only;
    let any = false;
    for (const group of groups) {
      const left = group.querySelector('[data-search]:not(.hidden, [hidden])');
      group.classList.toggle('hidden', narrowed && !left);
      any ||= Boolean(left);
    }
    if (none) none.hidden = !narrowed || any;
  };

  const order = () => {
    const by = ORDERS[sort?.value ?? ''];
    for (const { list, drawn } of lists) {
      const next = by
        ? [...drawn].sort((a, b) => by(a.dataset, b.dataset))
        : drawn;
      list.append(...next);
    }
  };

  keep('section', section);
  keep('sort', sort);
  box.addEventListener('input', look);
  section?.addEventListener('change', look);
  sort?.addEventListener('change', order);
  fix?.addEventListener('click', () => {
    const on = fix.getAttribute('aria-pressed') !== 'true';
    fix.setAttribute('aria-pressed', String(on));
    look();
  });
  // What a browser puts back into a field on "back" fires no event.
  order();
  look();
}
