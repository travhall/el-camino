/**
 * Shared class strings for the admin kit (plan 245): Button, Field, Flash and
 * EmptyState build on these, and a page that needs a bare control (a time
 * input in a table row, say) imports the same strings instead of pasting its
 * own. Only the `--status-*`, `--surface-*`, `--content-*`, `--border-*` and
 * `--ui-button-*` tokens are used, so light and dark come for free.
 */

export type ButtonVariant =
  'primary' | 'secondary' | 'outline' | 'quiet-danger';
export type ButtonSize = 'sm' | 'md';

// 44 px minimum touch target below `lg` (phone and tablet); desktop keeps the
// compact height.
const BUTTON_BASE =
  'inline-flex items-center justify-center font-sans transition-all ease-in-out duration-300 focus-visible:ring outline-hidden focus-visible:ring-offset-2 whitespace-nowrap min-h-11 lg:min-h-0 disabled:opacity-50 disabled:cursor-not-allowed';

const BUTTON_VARIANT: Record<ButtonVariant, string> = {
  primary:
    'font-semibold border-2 text-(--ui-button-text) bg-(--ui-button-surface) border-(--ui-button-border) hover:bg-(--ui-button-surface)/75 focus-visible:ring-(--ui-button-ring)',
  // A filled block, not an outline: --border-primary is the colour of the cells
  // buttons sit on, so an outlined one read as plain text there.
  secondary:
    'font-semibold border-2 border-transparent text-(--content-body) bg-(--surface-tertiary) hover:bg-(--surface-primary) focus-visible:ring-(--content-body)',
  // Second to a primary beside it in a title row, where it sits on the page
  // itself. The dark edge keeps it from reading as plain text.
  outline:
    'font-semibold border-2 text-(--content-heading) border-(--content-heading) hover:bg-(--surface-tertiary) focus-visible:ring-(--content-body)',
  // A deliberately quiet, dashed control for an action that removes something
  // but is not the point of the page (Hide, Remove).
  'quiet-danger':
    'font-medium border border-dashed text-(--content-meta) border-(--border-primary) hover:text-(--status-danger-strong) hover:border-(--status-danger-border) hover:bg-(--status-danger-bg) focus-visible:ring-(--status-danger-border)',
};

const BUTTON_SIZE: Record<ButtonSize, string> = {
  md: 'text-sm py-1.5 px-4',
  sm: 'text-sm py-1 px-3',
};

export function buttonClasses(
  options: {
    variant?: ButtonVariant;
    size?: ButtonSize;
    fullWidth?: boolean;
  } = {}
): string {
  const { variant = 'primary', size = 'md', fullWidth = false } = options;
  return [
    BUTTON_BASE,
    BUTTON_VARIANT[variant],
    BUTTON_SIZE[size],
    fullWidth ? 'w-full' : '',
  ]
    .filter(Boolean)
    .join(' ');
}

export type InputSize = 'sm' | 'md';

/** Text input, select and textarea. `block` fills its container's width. */
export function inputClasses(
  options: { size?: InputSize; block?: boolean } = {}
): string {
  const { size = 'md', block = true } = options;
  return [
    block ? 'w-full' : '',
    // The edge must show at 3:1 on any surface (WCAG 1.4.11)
    'border border-(--content-meta) bg-(--surface-primary) text-(--content-body) text-base lg:text-sm',
    size === 'sm' ? 'px-2 py-1.5' : 'px-3 py-2',
    // 44 px touch target on phone and tablet, as for buttons. `max-lg` rather
    // than `lg:min-h-0`, so a caller's own `min-h-*` still holds on desktop.
    'max-lg:min-h-11',
    'focus:outline-hidden focus:ring-2 focus:ring-(--content-body)/30 focus:ring-offset-1',
    'disabled:opacity-40 disabled:cursor-not-allowed',
  ]
    .filter(Boolean)
    .join(' ');
}

export type FlashTone = 'success' | 'info' | 'warning' | 'danger' | 'neutral';

const FLASH_TONE: Record<FlashTone, string> = {
  success:
    'bg-(--status-success-bg) border-(--status-success-border) text-(--status-success-text)',
  info: 'bg-(--status-info-bg) border-(--status-info-border) text-(--status-info-text)',
  warning:
    'bg-(--status-warning-bg) border-(--status-warning-border) text-(--status-warning-text)',
  danger:
    'bg-(--status-danger-bg) border-(--status-danger-border) text-(--status-danger-text)',
  neutral:
    'bg-(--status-neutral-bg) border-(--status-neutral-border) text-(--status-neutral-text)',
};

export function flashClasses(tone: FlashTone): string {
  return `mb-4 px-4 py-3 border text-sm ${FLASH_TONE[tone]}`;
}

/**
 * Warnings and errors interrupt (`alert`); a plain confirmation does not
 * (`status`), so a screen reader announces it politely.
 */
export function flashRole(tone: FlashTone): 'alert' | 'status' {
  return tone === 'danger' || tone === 'warning' ? 'alert' : 'status';
}

/** The filled heading over a block of rows. */
export const BAND_HEADING =
  'mb-1 flex min-h-11 items-center bg-(--surface-tertiary) px-4 font-display text-2xl leading-none font-extrabold text-(--content-heading)';
