/**
 * The one entrance every card grid uses: fade and rise, row by row.
 *
 * @vitest-environment node
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';

const read = (path: string) =>
  readFileSync(resolve(__dirname, '..', path), 'utf8');

const css = () => read('styles/animations/card-entrance.css');
const keyframes = () =>
  /@keyframes card-entrance\s*\{([\s\S]*?)\n\}/.exec(css())?.[1] ?? '';

/** The body of the first rule written for exactly this selector. */
const rule = (selector: string) => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\#]/g, '\\$&');
  return (
    new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{([^}]*)\\}`).exec(css())?.[1] ??
    ''
  );
};

describe('card entrance', () => {
  it('is loaded with the global styles', () => {
    expect(read('styles/global.css')).toContain(
      "@import './animations/card-entrance.css';"
    );
  });

  it('starts just above zero, so Chrome counts the card from first paint', () => {
    expect(keyframes()).toMatch(/from\s*\{[^}]*opacity:\s*0\.001/);
  });

  it('grows from 0.95 and rises 10px, as the production site does', () => {
    expect(keyframes()).toContain(
      'scale(var(--card-scale)) translate3d(0, var(--card-rise), 0)'
    );
    expect(rule(':root')).toContain('--card-scale: 0.95');
    expect(rule(':root')).toContain('--card-rise: 10px');
  });

  it('keeps production timing: half a second, a 100ms wave across a row', () => {
    expect(rule(':root')).toContain('--card-entrance-duration: 0.5s');
    expect(rule(':root')).toContain('--card-column-step: 100ms');
    expect(rule(':root')).toContain('--card-row-step: 0ms');
  });

  it('is quicker below 1024px, as production is', () => {
    const phone = css().slice(css().indexOf('(max-width: 1023px)'));

    expect(phone).toContain('--card-entrance-duration: 0.2s');
    expect(phone).toContain('--card-column-step: 30ms');
    // A one-column phone list still arrives one card after another
    expect(phone).toMatch(/:root\s*\{[^}]*--card-row-step:\s*30ms/);
  });

  it('gives News and home their own waves', () => {
    expect(rule('#filterable-article-grid')).toContain(
      '--card-row-step: 150ms'
    );
    expect(rule('#filterable-article-grid')).toContain(
      '--card-column-step: 60ms'
    );
    expect(rule('.article-grid')).toContain('--card-row-step: 50ms');
    expect(css()).toMatch(
      /\.article-grid \.article-card-wrapper:first-child\s*\{[^}]*--card-entrance-duration:\s*0\.75s/
    );
  });

  it('leaves no fill behind, so a filter can still fade a card out', () => {
    expect(css()).toMatch(/animation:[^;]*\bbackwards\b/);
    expect(css()).not.toMatch(/animation:[^;]*\b(both|forwards)\b/);
  });

  it('animates a product card only when it has been given a place', () => {
    expect(css()).not.toMatch(/\.product-card-wrapper\.opacity-100\s*[,{]/);
    expect(css()).toContain(".product-card-wrapper.opacity-100[style*='--i']");
  });

  it('holds the home cards back behind the first, as production does', () => {
    expect(rule('.article-grid')).toContain('--card-entrance-wait: 200ms');
    expect(css()).toMatch(
      /\.article-grid \.article-card-wrapper:first-child\s*\{[^}]*--card-entrance-wait:\s*0ms/
    );
  });

  it('starts after the page change, not underneath it', () => {
    expect(rule(':root[data-arrived]')).toContain(
      '--card-entrance-wait: 150ms'
    );
    expect(css()).toMatch(
      /animation-delay:\s*calc\(\s*var\(--card-entrance-wait\)/
    );
  });

  it('moves nothing when reduced motion is asked for', () => {
    const reduced = css().slice(
      css().indexOf('(prefers-reduced-motion: reduce)')
    );

    expect(reduced).toMatch(/animation:\s*none/);
    expect(reduced).toMatch(/transform:\s*none/);
    expect(reduced).toMatch(/transition:\s*none/);
  });
});
