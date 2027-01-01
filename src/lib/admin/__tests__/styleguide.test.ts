// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import uil from '@iconify-json/uil/icons.json';
import { KNOWN_PLATFORMS, socialIcon } from '../../socialLinks';
import {
  PALETTES,
  SITE_ICONS,
  STATUS_TONES,
  STOPS,
  THEME_TOKENS,
  UNUSED_STOPS,
  colorOf,
  inkOn,
  parseTokens,
} from '../styleguide';

const SRC = join(process.cwd(), 'src');
const tokens = parseTokens(
  readFileSync(join(SRC, 'styles/global.css'), 'utf8')
);

// Everything the site is made of, leaving out the style guide and tests
const sources = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
  .filter((file) => /\.(astro|ts|css)$/.test(file))
  .filter((file) => !/styleguide|__tests__/.test(file))
  .map((file) => ({ file, text: readFileSync(join(SRC, file), 'utf8') }));

describe('style guide colours', () => {
  const names = [
    ...PALETTES.flatMap((p) =>
      STOPS.map((stop) => `--color-elco-${p.key}-${stop}`)
    ),
    ...THEME_TOKENS.map(([token]) => token),
    ...STATUS_TONES.flatMap((tone) =>
      ['bg', 'border', 'text', 'strong'].map(
        (part) => `--status-${tone}-${part}`
      )
    ),
  ];

  it.each(['light', 'dark'] as const)(
    'has a colour for every swatch (%s)',
    (theme) => {
      const blank = names.filter(
        (name) => !/^oklch\(/.test(colorOf(tokens, name, theme))
      );
      expect(blank).toEqual([]);
    }
  );

  it('marks as unused exactly the stops nothing refers to', () => {
    const all = sources
      .map((s) => s.text.replace(/--color-elco-[\w-]+:[^;]*;/g, ''))
      .join('\n');
    const unused = PALETTES.flatMap((p) =>
      STOPS.map((stop) => `${p.key}-${stop}`)
    ).filter((name) => !new RegExp(`elco-${name}(?!\\d)`).test(all));
    // A stop came into use (or fell out of it): update UNUSED_STOPS
    expect([...UNUSED_STOPS].sort()).toEqual(unused.sort());
  });

  it('inks each swatch against its lightness', () => {
    expect(inkOn('oklch(99% 0.004 70)')).not.toBe(inkOn('oklch(18% 0 0)'));
    expect(colorOf(tokens, '--no-such-token')).toBe('');
  });
});

describe('style guide icons', () => {
  it('lists every icon the public site names', () => {
    const named = sources
      .filter((s) => !/admin|postEditor/i.test(s.file))
      .flatMap((s) => s.text.match(/uil:[a-z0-9-]+/g) ?? []);
    const local = readdirSync(join(SRC, 'assets/icons')).map((file) =>
      file.replace('.svg', '')
    );
    const marks = ['Icon', 'Logo', 'Monogram'];
    const expected = [
      ...new Set([...named, ...local.filter((n) => !marks.includes(n))]),
    ];
    // An icon was added or dropped: update SITE_ICONS
    expect([...SITE_ICONS].sort()).toEqual(expected.sort());
  });

  // A name with no icon behind it throws when the page renders
  it('names only icons that exist', () => {
    const social = [
      ...Object.keys(KNOWN_PLATFORMS),
      'mastodon',
      'constructor',
    ].map(socialIcon);
    const missing = [...SITE_ICONS, ...social].filter(
      (name) => name.startsWith('uil:') && !(name.slice(4) in uil.icons)
    );
    expect(missing).toEqual([]);
  });
});
