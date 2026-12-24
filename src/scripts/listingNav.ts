// The browser's side of a listing's address: read it, and change it in place.
import {
  listingUrl,
  readListingState,
  type CategoryBase,
  type ListingState,
} from '@/lib/filters/listingState';

export function categoryBase(): CategoryBase | undefined {
  const raw =
    document.querySelector<HTMLElement>('[data-listing]')?.dataset.categoryBase;
  return raw ? (JSON.parse(raw) as CategoryBase) : undefined;
}

export function currentState(): ListingState {
  return readListingState(
    window.location.pathname,
    window.location.search,
    categoryBase()
  );
}

/** Puts a choice in the address and tells the grid, rail and chips. */
export function commitListing(state: ListingState): void {
  history.pushState(
    {},
    '',
    listingUrl(state, window.location.pathname, categoryBase())
  );
  window.dispatchEvent(new CustomEvent('filterchange', { detail: state }));
}
