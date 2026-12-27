import { FilterCoordinator, GRID_CONFIGS } from '@/lib/filterCoordinator';
import { navigate } from 'astro:transitions/client';

// Section state keys in sessionStorage
const SECTION_KEYS: Record<string, string> = {
  'news-categories': 'news-filter-section-categories',
  'news-tags': 'news-filter-section-tags',
};

class NewsFiltersManager {
  private form!: HTMLFormElement | null;
  private container!: HTMLElement | null;
  private overlay!: HTMLElement | null;
  private abortController = new AbortController();

  // Simple state
  private isMobile: boolean = false;

  // Simple debouncing
  private submitTimeout: number | null = null;

  constructor() {
    this.form = document.getElementById('news-filter-form') as HTMLFormElement;
    this.container = document.getElementById('news-filter-container');
    this.overlay = document.getElementById('mobile-news-filter-overlay');

    if (!this.form) return;

    this.checkMobileState();
    this.setupMobileDrawer();
    this.setupAccordions();
    this.setupDesktopFiltering();
    this.setupClearButtons();
  }

  private checkMobileState(): void {
    this.isMobile = window.innerWidth < 1024;
    window.addEventListener(
      'resize',
      () => {
        this.isMobile = window.innerWidth < 1024;
      },
      { signal: this.abortController.signal }
    );
  }

  // Mobile (< 768px): bottom drawer / Tablet (768–1023px): right panel
  private initClosedState(): void {
    if (!this.container) return;
    if (window.innerWidth >= 1024) {
      // Desktop: lg: CSS handles visibility; clear any translate classes
      this.container.classList.remove('translate-x-full', 'translate-y-full');
      return;
    }
    if (window.innerWidth < 768) {
      this.container.classList.remove('translate-x-full');
      this.container.classList.add('translate-y-full');
    } else {
      this.container.classList.remove('translate-y-full');
      this.container.classList.add('translate-x-full');
    }
  }

  private setupMobileDrawer(): void {
    const toggle = document.getElementById('mobile-news-filter-toggle');
    const close = document.getElementById('mobile-news-filter-close');
    const { signal } = this.abortController;

    this.initClosedState();

    toggle?.addEventListener('click', () => this.openMobileDrawer(), {
      signal,
    });
    close?.addEventListener('click', () => this.closeMobileDrawer(), {
      signal,
    });
    this.overlay?.addEventListener('click', () => this.closeMobileDrawer(), {
      signal,
    });

    // When crossing the mobile/tablet boundary while drawer is closed, update
    // the hidden transform so it re-enters from the correct edge.
    window.addEventListener(
      'resize',
      () => {
        if (this.container?.classList.contains('opacity-0')) {
          this.initClosedState();
        }
      },
      { signal }
    );
  }

  private openMobileDrawer(): void {
    // Lower the header below <main>'s stacking context (z-10) so the filter
    // panel and overlay — which live inside <main> — can paint above it,
    // matching MiniCart's behavior. Body overflow:hidden prevents any scroll
    // that would expose the header being temporarily behind main content.
    const header = document.getElementById('site-header');
    if (header) header.style.zIndex = '9';

    this.overlay?.classList.remove('pointer-events-none', 'opacity-0');
    if (window.innerWidth < 768) {
      this.container?.classList.remove(
        'translate-y-full',
        'opacity-0',
        'pointer-events-none'
      );
    } else {
      this.container?.classList.remove(
        'translate-x-full',
        'opacity-0',
        'pointer-events-none'
      );
    }
    document.body.style.overflow = 'hidden';
  }

  private closeMobileDrawer(): void {
    this.overlay?.classList.add('opacity-0');
    if (window.innerWidth < 768) {
      this.container?.classList.add('translate-y-full', 'opacity-0');
    } else {
      this.container?.classList.add('translate-x-full', 'opacity-0');
    }

    let hasCompleted = false;
    const handleTransitionEnd = () => {
      if (hasCompleted) return;
      hasCompleted = true;
      this.overlay?.classList.add('pointer-events-none');
      this.container?.classList.add('pointer-events-none');
      const header = document.getElementById('site-header');
      if (header) header.style.zIndex = '';
    };

    this.container?.addEventListener('transitionend', handleTransitionEnd, {
      once: true,
    });
    setTimeout(handleTransitionEnd, 350);
    document.body.style.overflow = '';
  }

  private setupAccordions(): void {
    document
      .querySelectorAll<HTMLButtonElement>('[data-section-toggle]')
      .forEach((btn) => {
        const section = btn.dataset.sectionToggle!;
        const contentId = btn.getAttribute('aria-controls')!;
        const contentEl = document.getElementById(contentId);
        if (!contentEl) return;

        const storageKey = SECTION_KEYS[section];
        const savedState = storageKey
          ? sessionStorage.getItem(storageKey)
          : null;

        if (savedState === 'closed') {
          // Suppress transition so state restoration doesn't animate on page load
          contentEl.style.transition = 'none';
          contentEl.classList.add('is-closed');
          btn.setAttribute('aria-expanded', 'false');
          // Re-enable after two frames (browser has committed the layout)
          requestAnimationFrame(() =>
            requestAnimationFrame(() => {
              contentEl.style.transition = '';
            })
          );
        }

        btn.addEventListener(
          'click',
          () => {
            const isClosed = contentEl.classList.contains('is-closed');
            if (isClosed) {
              contentEl.classList.remove('is-closed');
              btn.setAttribute('aria-expanded', 'true');
              if (storageKey) sessionStorage.setItem(storageKey, 'open');
            } else {
              contentEl.classList.add('is-closed');
              btn.setAttribute('aria-expanded', 'false');
              if (storageKey) sessionStorage.setItem(storageKey, 'closed');
            }
          },
          { signal: this.abortController.signal }
        );
      });
  }

  private setupDesktopFiltering(): void {
    if (!this.form) return;

    const inputs = this.form.querySelectorAll(
      'input[type="checkbox"], input[type="radio"]'
    );
    inputs.forEach((input) => {
      input.addEventListener(
        'change',
        () => {
          if (!this.isMobile) this.debouncedSubmit();
        },
        { signal: this.abortController.signal }
      );
    });
  }

  private debouncedSubmit(): void {
    if (this.submitTimeout) clearTimeout(this.submitTimeout);
    this.submitTimeout = window.setTimeout(() => this.submitForm(), 150);
  }

  private submitForm(): void {
    if (!this.form) return;

    const formData = new FormData(this.form);
    const params = new URLSearchParams();
    formData.forEach((value, key) => params.append(key, value.toString()));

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

  private setupClearButtons(): void {
    const { signal } = this.abortController;

    for (const name of ['categories', 'tags']) {
      document.querySelector(`[data-clear-${name}]`)?.addEventListener(
        'click',
        () => {
          this.form
            ?.querySelectorAll<HTMLInputElement>(`input[name="${name}"]`)
            .forEach((box) => {
              box.checked = false;
            });
          if (!this.isMobile) this.debouncedSubmit();
        },
        { signal }
      );
    }

    document.querySelector('[data-clear-all-news-filters]')?.addEventListener(
      'click',
      () => {
        FilterCoordinator.coordinateExit(
          () => {
            navigate('/news');
          },
          '/news',
          GRID_CONFIGS.article
        );
      },
      { signal }
    );
  }

  public destroy(): void {
    this.abortController.abort();
    // A change still inside its 150 ms debounce must not navigate after the
    // router has started leaving the page.
    if (this.submitTimeout) clearTimeout(this.submitTimeout);
    document.body.style.overflow = '';
    const header = document.getElementById('site-header');
    if (header) header.style.zIndex = '';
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
