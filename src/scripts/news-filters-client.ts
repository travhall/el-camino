// The News filter column and, on a phone, its bottom bar and sheets. The look
// and sheet behaviour follow the shop listing (product-filters-client); the
// difference is that News is filtered on the server, so a choice navigates.
import { FilterCoordinator, GRID_CONFIGS } from '@/lib/filterCoordinator';
import { navigate } from 'astro:transitions/client';
import { fitRail } from './fitRail';
import type { SortPick } from './sortMenu';

type Sheet = 'category' | 'filter' | 'sort';

const SHEET_TITLES: Record<Sheet, string> = {
  category: 'Category',
  filter: 'Filter',
  sort: 'Sort',
};

// Section state keys in sessionStorage
const SECTION_KEYS: Record<string, string> = {
  'news-categories': 'news-filter-section-categories',
  'news-tags': 'news-filter-section-tags',
  'news-published': 'news-filter-section-published',
};

/** Choices that are what a bare /news shows, so the address leaves them out. */
const DEFAULTS: Record<string, string> = { sort: 'newest', view: 'grid' };

const isPhone = () => window.innerWidth < 1024;

class NewsFiltersManager {
  private form = document.getElementById(
    'news-filter-form'
  ) as HTMLFormElement | null;
  private container = document.getElementById('news-filter-container');
  private overlay = document.getElementById('news-filter-overlay');
  private abortController = new AbortController();
  private opener: HTMLElement | null = null;
  private submitTimeout: number | null = null;
  private frame = 0;

  constructor() {
    if (!this.form) return;
    const { signal } = this.abortController;

    this.form.addEventListener('change', (e) => this.changed(e), { signal });
    this.form.addEventListener('input', (e) => this.searchTags(e), { signal });
    this.form.addEventListener(
      'keydown',
      (e) => {
        // Enter in the tag search would apply the whole form
        const field = e.target as HTMLElement;
        if (e.key === 'Enter' && field.hasAttribute('data-tag-search')) {
          e.preventDefault();
        }
      },
      { signal }
    );
    this.form.addEventListener(
      'submit',
      (e) => {
        e.preventDefault();
        this.closeSheet();
        this.submitForm();
      },
      { signal }
    );

    this.setupSheets();
    this.setupAccordions();

    document.addEventListener('sortpick', (e) => this.sortPicked(e), {
      signal,
    });

    const fit = () => {
      cancelAnimationFrame(this.frame);
      this.frame = requestAnimationFrame(fitRail);
    };
    window.addEventListener('scroll', fit, { signal, passive: true });
    window.addEventListener('resize', fit, { signal });
    fit();
  }

  private boxes(name: string): HTMLInputElement[] {
    return Array.from(
      this.form?.querySelectorAll<HTMLInputElement>(`input[name="${name}"]`) ??
        []
    );
  }

  private changed(event: Event): void {
    const box = event.target as HTMLInputElement;
    if (!box.name) return;
    if (!isPhone()) {
      this.debouncedSubmit();
      return;
    }
    // A phone applies from the sheet's button; a Sort choice needs none
    if (box.name === 'sort') {
      this.closeSheet();
      this.submitForm();
    }
  }

  private sortPicked(event: Event): void {
    const { id, value } = (event as CustomEvent<SortPick>).detail;
    if (id !== 'news-sort') return;
    this.boxes('sort').forEach((b) => (b.checked = b.value === value));
    this.submitForm();
  }

  private searchTags(event: Event): void {
    const search = event.target as HTMLInputElement;
    if (!search.hasAttribute('data-tag-search')) return;
    const query = search.value.trim().toLowerCase();
    let hits = 0;
    this.form?.querySelectorAll<HTMLElement>('.news-tag').forEach((tag) => {
      // A picked tag is already on the row above the grid
      const hit =
        !!query &&
        (tag.dataset.name ?? '').includes(query) &&
        !tag.querySelector('input')?.checked;
      tag.classList.toggle('is-hit', hit);
      hits += Number(hit);
    });
    const none = this.form?.querySelector<HTMLElement>('[data-tag-none]');
    if (none) none.hidden = !query || hits > 0;
  }

  private debouncedSubmit(): void {
    if (this.submitTimeout) clearTimeout(this.submitTimeout);
    this.submitTimeout = window.setTimeout(() => this.submitForm(), 150);
  }

  private submitForm(): void {
    if (!this.form) return;

    const params = new URLSearchParams();
    new FormData(this.form).forEach((value, key) => {
      const text = value.toString();
      if (text && DEFAULTS[key] !== text) params.append(key, text);
    });

    // Nothing changed: stay where we are, page number and all
    const now = new URLSearchParams(window.location.search);
    now.delete('page');
    now.sort();
    const next = new URLSearchParams(params);
    next.sort();
    if (now.toString() === next.toString()) return;

    const targetUrl = params.toString()
      ? `${this.form.action}?${params.toString()}`
      : this.form.action;

    FilterCoordinator.coordinateExit(
      () => {
        navigate(targetUrl);
      },
      targetUrl,
      GRID_CONFIGS.article
    );
  }

  private setupSheets(): void {
    const { signal } = this.abortController;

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
      .querySelector('[data-sheet-close]')
      ?.addEventListener('click', () => this.closeSheet(), { signal });
    this.overlay?.addEventListener('click', () => this.closeSheet(), {
      signal,
    });
    document
      .querySelector('[data-sheet-clear]')
      ?.addEventListener('click', () => this.clearSheet(), { signal });
    document.addEventListener(
      'keydown',
      (e) => {
        if (e.key === 'Escape' && this.openName()) this.closeSheet();
      },
      { signal }
    );
  }

  private openName(): string {
    return this.container?.dataset.sheet ?? '';
  }

  private openSheet(sheet: Sheet, opener: HTMLElement): void {
    const element = this.container;
    if (!element) return;
    this.opener = opener;
    element.dataset.sheet = sheet;
    element.setAttribute('role', 'dialog');
    element.setAttribute('aria-modal', 'true');
    element.setAttribute('aria-label', SHEET_TITLES[sheet]);
    const title = element.querySelector('[data-sheet-title]');
    if (title) title.textContent = SHEET_TITLES[sheet];
    this.overlay?.classList.add('is-open');
    // Lower the header below <main> (z-10) so the sheet paints above it
    const header = document.getElementById('site-header');
    if (header) header.style.zIndex = '9';
    document.body.style.overflow = 'hidden';
    element.querySelector<HTMLElement>('[data-sheet-close]')?.focus();
  }

  private closeSheet(): void {
    const element = this.container;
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
    this.overlay?.classList.remove('is-open');
    const header = document.getElementById('site-header');
    if (header) header.style.zIndex = '';
    document.body.style.overflow = '';
  }

  private clearSheet(): void {
    if (this.openName() === 'category') {
      this.boxes('categories').forEach((b) => (b.checked = false));
    } else if (this.openName() === 'filter') {
      this.boxes('tags').forEach((b) => (b.checked = false));
      this.boxes('dateRange').forEach((b) => (b.checked = b.value === ''));
    }
  }

  private setupAccordions(): void {
    document
      .querySelectorAll<HTMLButtonElement>('[data-section-toggle]')
      .forEach((button) => {
        const content = document.getElementById(
          button.getAttribute('aria-controls')!
        );
        if (!content) return;
        const key = SECTION_KEYS[button.dataset.sectionToggle!];

        if (key && sessionStorage.getItem(key) === 'closed') {
          // Restoring what was shut must not animate on page load
          content.style.transition = 'none';
          content.classList.add('is-closed');
          button.setAttribute('aria-expanded', 'false');
          requestAnimationFrame(() =>
            requestAnimationFrame(() => {
              content.style.transition = '';
            })
          );
        }

        button.addEventListener(
          'click',
          () => {
            const open = content.classList.contains('is-closed');
            content.classList.toggle('is-closed', !open);
            button.setAttribute('aria-expanded', String(open));
            if (key) sessionStorage.setItem(key, open ? 'open' : 'closed');
            fitRail();
          },
          { signal: this.abortController.signal }
        );
      });
  }

  public destroy(): void {
    this.abortController.abort();
    cancelAnimationFrame(this.frame);
    // A change still inside its 150 ms debounce must not navigate after the
    // router has started leaving the page.
    if (this.submitTimeout) clearTimeout(this.submitTimeout);
    if (this.container) this.container.dataset.sheet = '';
    this.release();
  }
}

let currentInstance: NewsFiltersManager | null = null;

let initialized = false;

// Called once from NewsFilters.astro's script tag. This module does NOT
// re-execute on a view-transition swap, so the two document listeners are
// registered once here: a fresh NewsFiltersManager is built on every
// astro:page-load and torn down on astro:before-preparation.
export function init(): void {
  if (initialized) return;
  initialized = true;

  document.addEventListener('astro:page-load', () => {
    currentInstance?.destroy();
    currentInstance = new NewsFiltersManager();
  });

  document.addEventListener('astro:before-preparation', () => {
    currentInstance?.destroy();
    currentInstance = null;
  });
}
