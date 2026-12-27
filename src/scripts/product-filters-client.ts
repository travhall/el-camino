import { FilterCoordinator } from '@/lib/filterCoordinator';
import {
  collapseCategories,
  type ListingState,
} from '@/lib/filters/listingState';
import { commitListing, currentState } from './listingNav';

type Sheet = 'category' | 'filter' | 'sort';

const SHEET_TITLES: Record<Sheet, string> = {
  category: 'Category',
  filter: 'Filter',
  sort: 'Sort',
};

const form = () =>
  document.getElementById('filter-form') as HTMLFormElement | null;

function boxes(name: string): HTMLInputElement[] {
  return Array.from(
    form()?.querySelectorAll<HTMLInputElement>(`input[name="${name}"]`) ?? []
  );
}

const childBoxes = (parent: string) =>
  Array.from(
    form()?.querySelectorAll<HTMLInputElement>(
      `[data-children-of="${parent}"] input`
    ) ?? []
  );

/** Each ticked parent's subcategory slugs, as drawn. */
function categoryTree(): Record<string, string[]> {
  return Object.fromEntries(
    boxes('categories')
      .filter((b) => b.hasAttribute('data-parent'))
      .map((b) => [b.value, childBoxes(b.value).map((c) => c.value)])
  );
}

function checkedValues(name: string): string[] {
  return boxes(name)
    .filter((b) => b.checked)
    .map((b) => b.value);
}

function stateFromForm(): ListingState {
  const on = (name: string) => checkedValues(name).length > 0;
  return {
    brands: checkedValues('brands'),
    categories: collapseCategories(checkedValues('categories'), categoryTree()),
    availability: on('availability'),
    onSale: on('onSale'),
    sort: (checkedValues('sort')[0] ?? 'brand') as ListingState['sort'],
  };
}

// ── Drawing the current choice ───────────────────────────────────────────────

function setBadge(selector: string, count: number): void {
  const badge = document.querySelector<HTMLElement>(selector);
  if (!badge) return;
  badge.textContent = count > 0 ? String(count) : '';
  badge.hidden = count === 0;
}

function showClearLink(group: string, count: number): void {
  const link = document.querySelector<HTMLElement>(
    `[data-clear-group="${group}"]`
  );
  if (link) link.hidden = count === 0;
}

function setDockLabel(sheet: Sheet, count: number): void {
  const label = document.querySelector(`[data-dock-label="${sheet}"]`);
  if (label) {
    label.textContent = SHEET_TITLES[sheet] + (count ? ` (${count})` : '');
  }
}

function showSubcategories(): void {
  form()
    ?.querySelectorAll<HTMLElement>('[data-children-of]')
    .forEach((group) => {
      const parent = boxes('categories').find(
        (b) => b.value === group.dataset.childrenOf
      );
      const any = Array.from(group.querySelectorAll('input')).some(
        (b) => b.checked
      );
      group.hidden = !parent?.checked && !any;
    });
}

function showSummary(state: ListingState): void {
  setBadge('[data-category-badge]', state.categories.length);
  setBadge('[data-brand-badge]', state.brands.length);
  showClearLink('categories', state.categories.length);
  showClearLink('brands', state.brands.length);
  setDockLabel('category', state.categories.length);
  setDockLabel(
    'filter',
    state.brands.length + Number(state.availability) + Number(state.onSale)
  );
}

/** Ticks the boxes to match a choice made elsewhere (a chip, the back button). */
function drawState(state: ListingState): void {
  const tree = categoryTree();
  const categories = new Set([
    ...state.categories,
    ...state.categories.flatMap((slug) => tree[slug] ?? []),
  ]);
  boxes('brands').forEach((b) => (b.checked = state.brands.includes(b.value)));
  boxes('categories').forEach((b) => (b.checked = categories.has(b.value)));
  boxes('availability').forEach((b) => (b.checked = state.availability));
  boxes('onSale').forEach((b) => (b.checked = state.onSale));
  boxes('sort').forEach((b) => (b.checked = b.value === state.sort));
  showSubcategories();
  showSummary(state);
}

function updateCount(count: number, total: number): void {
  const text =
    count === total ? `${total} products` : `${count} of ${total} products`;
  document.querySelectorAll('[data-result-count]').forEach((el) => {
    el.textContent = text;
  });
  const done = document.querySelector('[data-sheet-done]');
  if (done) done.textContent = `Show ${count} products`;
  const liveRegion = document.getElementById('filter-results-live-region');
  if (liveRegion) {
    setTimeout(() => {
      liveRegion.textContent =
        count === total
          ? `Showing all ${total} products`
          : `Filtered to ${count} of ${total} products`;
    }, 100);
  }
}

/**
 * The desktop column ends at the bottom of the window, both before the page is
 * scrolled and once it is stuck under the chips row.
 */
function fitRail(): void {
  const rail = document.querySelector<HTMLElement>('[data-rail]');
  if (!rail) return;
  if (!window.matchMedia('(min-width: 1024px)').matches) {
    rail.style.top = '';
    rail.style.maxHeight = '';
    endOnWholeRow(rail, false);
    return;
  }
  const header =
    document.getElementById('site-header')?.getBoundingClientRect().height ?? 0;
  const toolbar =
    document.querySelector<HTMLElement>('[data-toolbar]')?.offsetHeight ?? 0;
  const top = header + toolbar;
  rail.style.top = `${top}px`;
  rail.style.maxHeight = `${window.innerHeight - Math.max(top, rail.getBoundingClientRect().top) - 4}px`;
  endOnWholeRow(rail, true);
}

/** A brand list that scrolls stops after a row: a sliver reads as a stray gap. */
function endOnWholeRow(rail: HTMLElement, snap: boolean): void {
  const list = rail.querySelector<HTMLElement>('.lf-brand .lf-list');
  if (!list) return;
  const scrolled = list.scrollTop;
  list.style.maxHeight = '';
  if (!snap || list.scrollHeight <= list.clientHeight) return;
  const start = list.getBoundingClientRect().top - list.scrollTop;
  const end = Array.from(list.querySelectorAll('.lf-opt'))
    .map((row) => row.getBoundingClientRect().bottom - start)
    .filter((bottom) => bottom <= list.clientHeight + 0.5)
    .pop();
  if (end) list.style.maxHeight = `${end}px`;
  list.scrollTop = scrolled;
}

// ── One page's controls ──────────────────────────────────────────────────────

class ProductFilters {
  private abortController = new AbortController();
  private opener: HTMLElement | null = null;
  private frame = 0;

  constructor() {
    const element = form();
    if (!element) return;
    const { signal } = this.abortController;

    element.addEventListener('change', (e) => this.changed(e), { signal });
    element.addEventListener(
      'submit',
      (e) => {
        e.preventDefault();
        this.closeSheet();
      },
      { signal }
    );
    element.addEventListener('input', (e) => this.searchBrands(e), { signal });

    document
      .querySelectorAll<HTMLElement>('[data-open-sheet]')
      .forEach((button) =>
        button.addEventListener(
          'click',
          () => this.openSheet(button.dataset.openSheet as Sheet, button),
          { signal }
        )
      );
    document
      .getElementById('mobile-filter-close')
      ?.addEventListener('click', () => this.closeSheet(), { signal });
    document
      .getElementById('mobile-filter-overlay')
      ?.addEventListener('click', () => this.closeSheet(), { signal });
    document
      .querySelector('[data-sheet-clear]')
      ?.addEventListener('click', () => this.clearSheet(), { signal });
    document
      .querySelectorAll<HTMLElement>('[data-clear-group]')
      .forEach((link) =>
        link.addEventListener('click', () => this.clearGroup(link), { signal })
      );
    document.addEventListener(
      'keydown',
      (e) => {
        if (e.key === 'Escape' && this.openName()) this.closeSheet();
      },
      { signal }
    );

    const fit = () => {
      cancelAnimationFrame(this.frame);
      this.frame = requestAnimationFrame(fitRail);
    };
    window.addEventListener('scroll', fit, { signal, passive: true });
    window.addEventListener('resize', fit, { signal });
    window.addEventListener('filterchange', fit, { signal });
    // A folding section changes the room the brand list has
    document
      .querySelector('[data-rail]')
      ?.addEventListener('transitionend', fit, { signal });

    this.setupAccordions();
    showSubcategories();
    showSummary(currentState());
    fit();
  }

  private changed(event: Event): void {
    const box = event.target as HTMLInputElement;
    if (!box.name) return;

    if (box.name === 'categories') {
      if (box.hasAttribute('data-parent')) {
        childBoxes(box.value).forEach((c) => (c.checked = box.checked));
      } else {
        const group = box.closest<HTMLElement>('[data-children-of]');
        const parent = boxes('categories').find(
          (b) => b.value === group?.dataset.childrenOf
        );
        if (group && parent) {
          parent.checked = childBoxes(parent.value).every((c) => c.checked);
        }
      }
    }

    commitListing(stateFromForm());
    if (box.name === 'sort' && this.openName() === 'sort') this.closeSheet();
  }

  private searchBrands(event: Event): void {
    const search = event.target as HTMLInputElement;
    if (!search.hasAttribute('data-brand-search')) return;
    const query = search.value.trim().toLowerCase();
    boxes('brands').forEach((b) => {
      const row = b.closest<HTMLElement>('label');
      if (row) row.hidden = !b.value.toLowerCase().includes(query);
    });
  }

  private sheetElement(): HTMLElement | null {
    return document.getElementById('filter-container');
  }

  private openName(): string {
    return this.sheetElement()?.dataset.sheet ?? '';
  }

  private openSheet(sheet: Sheet, opener: HTMLElement): void {
    const element = this.sheetElement();
    if (!element) return;
    this.opener = opener;
    element.dataset.sheet = sheet;
    element.setAttribute('role', 'dialog');
    element.setAttribute('aria-modal', 'true');
    element.setAttribute('aria-label', SHEET_TITLES[sheet]);
    const title = element.querySelector('[data-sheet-title]');
    if (title) title.textContent = SHEET_TITLES[sheet];
    document.getElementById('mobile-filter-overlay')?.classList.add('is-open');
    // Lower the header below <main> (z-10) so the sheet paints above it
    const header = document.getElementById('site-header');
    if (header) header.style.zIndex = '9';
    document.body.style.overflow = 'hidden';
    document.getElementById('mobile-filter-close')?.focus();
  }

  private closeSheet(): void {
    const element = this.sheetElement();
    if (!element || !this.openName()) return;
    element.dataset.sheet = '';
    element.removeAttribute('role');
    element.removeAttribute('aria-modal');
    element.removeAttribute('aria-label');
    this.release();
    this.opener?.focus();
    this.opener = null;
  }

  private release(): void {
    document
      .getElementById('mobile-filter-overlay')
      ?.classList.remove('is-open');
    const header = document.getElementById('site-header');
    if (header) header.style.zIndex = '';
    document.body.style.overflow = '';
  }

  private clearSheet(): void {
    const names: Record<string, string[]> = {
      category: ['categories'],
      filter: ['brands', 'availability', 'onSale'],
    };
    (names[this.openName()] ?? []).forEach((name) =>
      boxes(name).forEach((b) => (b.checked = false))
    );
    commitListing(stateFromForm());
  }

  private clearGroup(link: HTMLElement): void {
    boxes(link.dataset.clearGroup!).forEach((b) => (b.checked = false));
    commitListing(stateFromForm());
    // The link hides itself, which would drop focus to the top of the page
    link
      .closest('section')
      ?.querySelector<HTMLElement>('[data-section-toggle]')
      ?.focus();
  }

  /**
   * Sections fold while the page is up and nothing is remembered, so every load
   * shows what the server drew. Restoring a saved state moved things on screen.
   */
  private setupAccordions(): void {
    document
      .querySelectorAll<HTMLButtonElement>('[data-section-toggle]')
      .forEach((button) => {
        const content = document.getElementById(
          button.getAttribute('aria-controls')!
        );
        if (!content) return;
        button.addEventListener(
          'click',
          () => {
            const open = content.classList.contains('is-closed');
            content.classList.toggle('is-closed', !open);
            button.setAttribute('aria-expanded', String(open));
            fitRail();
          },
          { signal: this.abortController.signal }
        );
      });
  }

  public destroy(): void {
    this.abortController.abort();
    cancelAnimationFrame(this.frame);
    const element = this.sheetElement();
    if (element) element.dataset.sheet = '';
    this.release();
  }
}

let currentInstance: ProductFilters | null = null;

let initialized = false;

// Called once from ProductFilters.astro's script tag. This module does NOT
// re-execute on a view-transition swap, so the window/document listeners are
// registered once here, and a fresh ProductFilters instance is built on every
// astro:page-load and torn down on astro:before-preparation.
export function init(): void {
  if (initialized) return;
  initialized = true;

  window.addEventListener('filterresult', (e: Event) => {
    const { count, total } = (
      e as CustomEvent<{ count: number; total: number }>
    ).detail;
    updateCount(count, total);
  });

  window.addEventListener('filterchange', (e: Event) => {
    drawState((e as CustomEvent<ListingState>).detail);
  });

  document.addEventListener('astro:after-swap', () => {
    // Ensure incoming cards start invisible so entrance animation plays correctly
    document
      .querySelectorAll<HTMLElement>('.product-card-wrapper')
      .forEach((card) => {
        if (!card.classList.contains('opacity-100')) {
          card.classList.add('opacity-0');
        }
      });
  });

  document.addEventListener('astro:page-load', () => {
    const grid = document.getElementById('filterable-product-grid');
    if (grid) {
      grid.style.visibility = 'visible';
      grid.style.opacity = '1';
    }
    document.body.classList.remove('filtering-in-progress');
  });

  FilterCoordinator.initialize();

  document.addEventListener('astro:page-load', () => {
    currentInstance?.destroy();
    currentInstance = new ProductFilters();
  });

  document.addEventListener('astro:before-preparation', () => {
    currentInstance?.destroy();
    currentInstance = null;
    FilterCoordinator.reset();
  });
}
