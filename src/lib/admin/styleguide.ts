/**
 * Data for the style guide page (/admin/content/styleguide). Colour values are
 * read from global.css itself, so a swatch cannot come out blank: Tailwind only
 * emits a colour variable that something refers to, and the guide shows them
 * all. The two hand-kept lists (unused stops, icons) are checked against the
 * source by __tests__/styleguide.test.ts.
 */

export const STOPS = [
  '50',
  '100',
  '200',
  '300',
  '400',
  '500',
  '600',
  '700',
  '800',
  '900',
] as const;

export const PALETTES = [
  { name: 'Beeswax', key: 'beeswax' },
  { name: 'Black Pearl', key: 'black-pearl' },
  { name: 'Fig Leaf', key: 'fig-leaf' },
  { name: 'Honey Cream', key: 'honey-cream' },
  { name: 'Sweet Tea', key: 'sweet-tea' },
] as const;

/** Palette stops that nothing on the site uses. */
export const UNUSED_STOPS: readonly string[] = [
  'beeswax-600',
  'black-pearl-50',
  'black-pearl-100',
  'black-pearl-200',
  'black-pearl-300',
  'black-pearl-400',
  'black-pearl-500',
  'black-pearl-600',
  'black-pearl-700',
  'black-pearl-800',
  'black-pearl-900',
  'fig-leaf-200',
  'honey-cream-50',
  'honey-cream-100',
  'honey-cream-400',
  'honey-cream-500',
  'honey-cream-600',
  'honey-cream-700',
  'sweet-tea-900',
];

export const THEME_TOKENS: readonly [token: string, use: string][] = [
  ['--surface-primary', 'Page'],
  ['--surface-secondary', 'Blocks and cells'],
  ['--surface-tertiary', 'Band headings, options'],
  ['--surface-featured', 'Featured post'],
  ['--content-heading', 'Headings'],
  ['--content-body', 'Body copy'],
  ['--content-meta', 'Labels'],
  ['--content-emphasis', 'Highlights'],
  ['--content-link', 'Links, price'],
  ['--ui-button-surface', 'Primary button'],
  ['--ui-button-secondary-surface', 'Secondary button'],
  ['--ui-variant-selected-surface', 'Chosen option'],
  ['--ui-input-border', 'Field edge'],
  ['--ui-accent', 'Accent'],
  ['--product-discount', 'Discount'],
  ['--free-shipping-bar', 'Free shipping bar'],
];

export const STATUS_TONES = [
  'success',
  'info',
  'warning',
  'danger',
  'highlight',
  'neutral',
] as const;

/** Every icon the public site names (the admin's are left out). */
export const SITE_ICONS: readonly string[] = [
  'notify',
  'peek',
  'uil:angle-down',
  'uil:angle-left',
  'uil:angle-right',
  'uil:arrow-right',
  'uil:bars',
  'uil:check-circle',
  'uil:exclamation-triangle',
  'uil:facebook',
  'uil:instagram',
  'uil:linkedin',
  'uil:shopping-cart',
  'uil:link',
  'uil:snapchat-ghost',
  'uil:times',
  'uil:twitter',
  'uil:youtube',
];

export type Theme = 'light' | 'dark';

export interface Tokens {
  light: Map<string, string>;
  dark: Map<string, string>;
}

function declarations(block: string): [string, string][] {
  return [...block.matchAll(/(--[\w-]+):\s*([^;{}]+);/g)].map((m) => [
    m[1],
    m[2].trim(),
  ]);
}

/** The custom properties of global.css, per theme. */
export function parseTokens(css: string): Tokens {
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const theme = /@theme inline \{([\s\S]*?)\n\}/.exec(bare)?.[1] ?? '';
  const dark = /\n\.dark \{([\s\S]*?)\n\}/.exec(bare)?.[1] ?? '';
  const light = new Map(declarations(theme));
  return { light, dark: new Map([...light, ...declarations(dark)]) };
}

/** A token's colour, with `var()` chains followed. '' if there is none. */
export function colorOf(
  tokens: Tokens,
  name: string,
  theme: Theme = 'light'
): string {
  let value = tokens[theme].get(name) ?? '';
  for (let hop = 0; hop < 5; hop++) {
    const ref = /^var\((--[\w-]+)\)$/.exec(value);
    if (!ref) return value;
    value = tokens[theme].get(ref[1]) ?? '';
  }
  return '';
}

/** Dark ink on light swatches, light ink on dark ones. */
export function inkOn(color: string): string {
  const lightness = Number(/oklch\(\s*([\d.]+)%/.exec(color)?.[1] ?? 100);
  return lightness < 62 ? 'oklch(100% 0 0)' : 'oklch(18% 0.024 70)';
}
