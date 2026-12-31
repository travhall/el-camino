import { revealCards, revealOnScroll } from '@/lib/ui/revealCards';

// Check for reduced motion preference
const prefersReducedMotion = window.matchMedia(
  '(prefers-reduced-motion: reduce)'
).matches;

const hiddenCards = () =>
  Array.from(
    document.querySelectorAll<HTMLElement>('.article-card-wrapper.opacity-0')
  );

// The first cards come from the server already shown; the news grid's later ones
// are revealed as they are scrolled to. The entrance itself is CSS. With reduced
// motion there is nothing to time, so they are all shown at once.
function revealHiddenCards() {
  const cards = hiddenCards();
  if (!cards.length) return;

  if (prefersReducedMotion) {
    revealCards(cards);
    return;
  }

  const observer = revealOnScroll();
  cards.forEach((card) => observer.observe(card));
}

let initialized = false;

// Called once from ArticleGrid.astro's script tag. This module does NOT
// re-execute on a view-transition swap, so the page-load, articleGridReady and
// pageshow listeners are registered once here (in the original order).
export function init(): void {
  if (initialized) return;
  initialized = true;

  // Initialize on page load
  document.addEventListener('astro:page-load', () => {
    const filterableGrid = document.getElementById('filterable-article-grid');
    if (filterableGrid) {
      // Make filterable grid visible
      filterableGrid.style.opacity = '1';
    }

    revealHiddenCards();

    // SIMPLIFIED: Basic lazy loading without heavy intersection observer
    const lazyImages = document.querySelectorAll('img[data-src]');
    if (lazyImages.length > 0 && 'IntersectionObserver' in window) {
      if (lazyImages.length > 6) {
        const imageObserver = new IntersectionObserver(
          (entries) => {
            entries.forEach((entry) => {
              if (entry.isIntersecting) {
                const img = entry.target as HTMLImageElement;
                if (img.dataset.src) {
                  img.src = img.dataset.src;
                  img.removeAttribute('data-src');
                  imageObserver.unobserve(img);
                }
              }
            });
          },
          { rootMargin: '100px' }
        );

        lazyImages.forEach((img) => imageObserver.observe(img));
      } else {
        lazyImages.forEach((img: Element) => {
          const imgEl = img as HTMLImageElement;
          if (imgEl.dataset.src) {
            imgEl.src = imgEl.dataset.src;
            imgEl.removeAttribute('data-src');
          }
        });
      }
    }
  });

  // Listen for articleGridReady event from FilterCoordinator
  window.addEventListener('articleGridReady', () => {
    revealHiddenCards();
  });

  // BFCache restore: the DOM comes back as it was left. Show any card still
  // waiting, so nothing is missing from the restored page.
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) revealCards(hiddenCards());
  });
}
