/**
 * Shows cards that were waiting (to be scrolled to, or filtered back in). The
 * entrance itself is CSS (src/styles/animations/card-entrance.css); this says
 * where each card sits so it can be delayed row by row. A batch counts its rows
 * from its own first row, so a card far down the page waits no longer than one
 * at the top.
 */
/** Reveals the observed cards as they are scrolled to, one batch at a time. */
export function revealOnScroll(): IntersectionObserver {
  return new IntersectionObserver(
    (entries, observer) => {
      const arrived = entries
        .filter((entry) => entry.isIntersecting)
        .map((entry) => entry.target as HTMLElement);
      arrived.forEach((card) => observer.unobserve(card));
      revealCards(arrived);
    },
    { threshold: 0.1, rootMargin: '200px' }
  );
}

export function revealCards(cards: HTMLElement[]): void {
  const grid = cards[0]?.parentElement;
  if (!grid) return;

  const cols = Number(getComputedStyle(grid).getPropertyValue('--cols')) || 1;
  const shown = Array.from(grid.children).filter(
    (card) => (card as HTMLElement).style.display !== 'none'
  );
  const places = cards.map((card) => shown.indexOf(card));
  const before = Math.floor(Math.min(...places) / cols) * cols;

  cards.forEach((card, i) => {
    card.style.setProperty('--i', String(places[i] - before));
    card.classList.remove('opacity-0');
    card.classList.add('opacity-100');
  });
}
