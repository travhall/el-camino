/**
 * The "⋯" menu on a row of the Posts list is a `<details>`, so it opens with
 * no script. This closes it: on a press elsewhere, on Escape, and when another
 * opens.
 */
export function init(): void {
  const menus = [
    ...document.querySelectorAll<HTMLDetailsElement>('[data-row-menu]'),
  ];
  if (!menus.length) return;
  const closeAllBut = (keep?: Node) => {
    for (const menu of menus) {
      if (!keep || !menu.contains(keep)) menu.open = false;
    }
  };

  document.addEventListener('click', (event) =>
    closeAllBut(event.target as Node)
  );
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    const open = menus.find((menu) => menu.open);
    closeAllBut();
    open?.querySelector('summary')?.focus();
  });
}
