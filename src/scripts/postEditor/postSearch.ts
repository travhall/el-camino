/**
 * The search box on the Posts list: hides the rows that do not hold every word
 * typed. With a class, so that rows hidden for other reasons stay hidden.
 */
export function init(): void {
  const box = document.querySelector<HTMLInputElement>('[data-post-search]');
  if (!box) return;
  const rows = [...document.querySelectorAll<HTMLElement>('[data-search]')];
  const sections = new Set(rows.map((row) => row.closest('section')!));
  const none = document.querySelector<HTMLElement>('[data-no-match]');

  const look = () => {
    const words = box.value.toLowerCase().split(/\s+/).filter(Boolean);
    for (const row of rows) {
      const found = words.every((word) => row.dataset.search!.includes(word));
      row.classList.toggle('hidden', !found);
    }
    let any = false;
    for (const section of sections) {
      const left = section.querySelector(
        '[data-search]:not(.hidden, [hidden])'
      );
      section.classList.toggle('hidden', words.length > 0 && !left);
      any ||= Boolean(left);
    }
    if (none) none.hidden = words.length === 0 || any;
  };

  box.addEventListener('input', look);
  // What a browser puts back into the box on "back" fires no event.
  look();
}
