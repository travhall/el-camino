import { FilterCoordinator } from '@/lib/filterCoordinator';
import type { ListingState } from '@/lib/filters/listingState';
import { commitListing, currentState } from './listingNav';

// ── Chips ────────────────────────────────────────────────────────────────────
// Same markup as AppliedFilters.astro draws on the server.

const REMOVE_SELECTOR =
  '[data-remove-brand], [data-filter-type="categories"], [data-remove-availability], [data-remove-on-sale]';

function buildChip(label: string, ariaLabel: string): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'lf-chip';
  button.dataset.chip = '';
  button.setAttribute('aria-label', ariaLabel);

  const text = document.createElement('span');
  text.textContent = label;
  const cross = document.createElement('span');
  cross.setAttribute('aria-hidden', 'true');
  cross.textContent = '×';
  button.append(text, cross);
  return button;
}

function buildChips(
  state: ListingState,
  names: Record<string, string>
): HTMLButtonElement[] {
  const chips = state.brands.map((brand) => {
    const chip = buildChip(brand, `Remove ${brand} filter`);
    chip.dataset.removeBrand = brand;
    return chip;
  });

  state.categories.forEach((slug) => {
    const name = names[slug] || slug;
    const chip = buildChip(name, `Remove ${name} filter`);
    chip.dataset.filterType = 'categories';
    chip.dataset.filterValue = slug;
    chips.push(chip);
  });

  if (state.availability) {
    const chip = buildChip('In stock', 'Remove in stock only filter');
    chip.dataset.removeAvailability = '';
    chips.push(chip);
  }

  if (state.onSale) {
    const chip = buildChip('On sale', 'Remove on sale only filter');
    chip.dataset.removeOnSale = '';
    chips.push(chip);
  }

  return chips;
}

// ── Focus + announcement bookkeeping ─────────────────────────────────────────
// Set right before a chip-driven change is dispatched, then consumed once by
// draw(). Stays null for changes that come from elsewhere (the rail or a
// sheet), so the chips don't steal focus for changes they didn't cause.

let pendingFocusIndex: number | null = null;
let pendingRemovedLabel: string | null = null;

const removeButtons = () =>
  Array.from(
    document.querySelectorAll<HTMLElement>(
      `#applied-filters-row :is(${REMOVE_SELECTOR})`
    )
  );

function focusHeading(container: HTMLElement): void {
  const heading = document.querySelector('h1');
  if (!heading) {
    container.focus();
    return;
  }
  if (!heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1');
  heading.focus();
}

function announceRemoval(): void {
  if (!pendingRemovedLabel) return;
  const region = document.getElementById('applied-filters-live-region');
  if (region) {
    region.textContent = '';
    const label = pendingRemovedLabel;
    window.setTimeout(() => {
      region.textContent = `${label} filter removed`;
    }, 50);
  }
  pendingRemovedLabel = null;
}

function draw(state: ListingState): void {
  const container = document.getElementById('applied-filters-container');
  const row = document.getElementById('applied-filters-row');
  if (!container || !row) return;

  const names = JSON.parse(container.dataset.categoryNames || '{}') as Record<
    string,
    string
  >;
  const chips = buildChips(state, names);

  if (chips.length === 0) {
    // Focus while still visible — a hidden element can't take focus.
    if (pendingFocusIndex !== null) focusHeading(container);
    container.classList.add('no-filters');
    row.replaceChildren();
    pendingFocusIndex = null;
    announceRemoval();
    return;
  }

  container.classList.remove('no-filters');

  const clearAll = document.createElement('button');
  clearAll.type = 'button';
  clearAll.className = 'lf-chip';
  clearAll.dataset.chip = '';
  clearAll.dataset.clearAllFilters = '';
  clearAll.textContent = 'Clear all';
  row.replaceChildren(...chips, clearAll);

  if (pendingFocusIndex !== null) {
    const buttons = removeButtons();
    buttons[Math.min(pendingFocusIndex, buttons.length - 1)]?.focus();
    pendingFocusIndex = null;
  }
  announceRemoval();
}

// ── Removing ─────────────────────────────────────────────────────────────────

function handleClick(event: Event): void {
  const button = (event.target as HTMLElement).closest<HTMLElement>(
    `${REMOVE_SELECTOR}, [data-clear-all-filters]`
  );
  if (!button) return;

  const state = currentState();
  const { removeBrand, filterValue, clearAllFilters } = button.dataset;
  pendingFocusIndex = Math.max(removeButtons().indexOf(button), 0);

  if (clearAllFilters !== undefined) {
    pendingRemovedLabel = 'All';
    commitListing({
      ...state,
      brands: [],
      categories: [],
      availability: false,
      onSale: false,
    });
  } else if (removeBrand) {
    pendingRemovedLabel = removeBrand;
    commitListing({
      ...state,
      brands: state.brands.filter((b) => b !== removeBrand),
    });
  } else if (filterValue) {
    pendingRemovedLabel =
      button.querySelector('span')?.textContent ?? filterValue;
    commitListing({
      ...state,
      categories: state.categories.filter((c) => c !== filterValue),
    });
  } else if (button.dataset.removeAvailability !== undefined) {
    pendingRemovedLabel = 'In stock only';
    commitListing({ ...state, availability: false });
  } else {
    pendingRemovedLabel = 'On sale only';
    commitListing({ ...state, onSale: false });
  }
}

let initialized = false;

// Called once from AppliedFilters.astro's script tag. This module does NOT
// re-execute on a view-transition swap; clicks are caught on the document, so
// each swapped-in page needs no re-binding.
export function init(): void {
  if (initialized) return;
  initialized = true;

  FilterCoordinator.initialize();

  window.addEventListener('filterchange', (e: Event) => {
    draw((e as CustomEvent<ListingState>).detail);
  });

  document.addEventListener('click', handleClick);
}
