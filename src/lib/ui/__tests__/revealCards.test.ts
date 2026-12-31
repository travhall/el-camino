/**
 * @vitest-environment happy-dom
 */
import { describe, it, expect } from 'vitest';
import { revealCards } from '../revealCards';

/** A grid of `count` hidden cards, `cols` to a row. */
function grid(count: number, cols?: number, hidden: number[] = []) {
  const style = cols ? ` style="--cols: ${cols}"` : '';
  const cards = Array.from({ length: count }, (_, i) => {
    const gone = hidden.includes(i) ? ' style="display: none"' : '';
    return `<article class="opacity-0"${gone}></article>`;
  }).join('');
  document.body.innerHTML = `<div${style}>${cards}</div>`;
  return Array.from(document.querySelectorAll<HTMLElement>('article'));
}

const places = (cards: HTMLElement[]) =>
  cards.map((card) => card.style.getPropertyValue('--i'));

describe('revealCards', () => {
  it('swaps each card from hidden to shown', () => {
    const cards = grid(2, 2);

    revealCards(cards);

    for (const card of cards) {
      expect(card.classList.contains('opacity-0')).toBe(false);
      expect(card.classList.contains('opacity-100')).toBe(true);
    }
  });

  it('counts rows from the first row of the batch and keeps the column', () => {
    // Five across: card 16 is the second in its row, card 20 starts the next.
    const batch = grid(30, 5).slice(16, 21);

    revealCards(batch);

    expect(places(batch)).toEqual(['1', '2', '3', '4', '5']);
  });

  it('does not count cards that are filtered away', () => {
    const cards = grid(5, 2, [0, 1]);

    revealCards([cards[2], cards[3], cards[4]]);

    expect(places(cards.slice(2))).toEqual(['0', '1', '2']);
  });

  it('takes one column when the grid does not say', () => {
    const cards = grid(3);

    revealCards(cards.slice(1));

    expect(places(cards.slice(1))).toEqual(['0', '1']);
  });

  it('does nothing with no cards', () => {
    expect(() => revealCards([])).not.toThrow();
  });
});
