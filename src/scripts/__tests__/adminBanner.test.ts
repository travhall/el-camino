// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { init, MAX_BANNER_CHARS } from '../adminBanner';
import { EMPTY_BANNER_MESSAGE } from '@/lib/admin/storefront';

const PAGE = `
  <input type="checkbox" id="banner-active" />
  <textarea id="banner-text"></textarea>
  <input type="date" id="banner-expires" />
  <span id="banner-count"></span>
  <p id="banner-state" data-today="2026-11-29"></p>
  <div id="banner-preview" class="hidden"><span id="banner-preview-text"></span></div>`;

const $ = (id: string) => document.getElementById(id) as HTMLElement;
const text = () => $('banner-text') as HTMLTextAreaElement;
const active = () => $('banner-active') as HTMLInputElement;
const expires = () => $('banner-expires') as HTMLInputElement;
const type = (value: string) => {
  text().value = value;
  text().dispatchEvent(new Event('input', { bubbles: true }));
};
const toggle = (on: boolean) => {
  active().checked = on;
  active().dispatchEvent(new Event('change', { bubbles: true }));
};
const setExpiry = (value: string) => {
  expires().value = value;
  expires().dispatchEvent(new Event('change', { bubbles: true }));
};

describe('adminBanner', () => {
  let teardown: () => void;

  beforeEach(() => {
    document.body.innerHTML = PAGE;
    teardown = init();
  });
  afterEach(() => {
    teardown();
    document.body.innerHTML = '';
  });

  it('starts by saying it is not showing, with nothing to preview', () => {
    expect($('banner-state').textContent).toBe('Not showing: switched off');
    expect($('banner-count').textContent).toBe(`0 / ${MAX_BANNER_CHARS}`);
    expect($('banner-preview').classList.contains('hidden')).toBe(true);
  });

  it('counts characters as you type', () => {
    type('Sale Saturday');
    expect($('banner-count').textContent).toBe(`13 / ${MAX_BANNER_CHARS}`);
  });

  it('warns as the limit nears', () => {
    type('x'.repeat(MAX_BANNER_CHARS - 20));
    expect(
      $('banner-count').classList.contains('text-(--status-warning-text)')
    ).toBe(true);
    type('short');
    expect(
      $('banner-count').classList.contains('text-(--status-warning-text)')
    ).toBe(false);
  });

  it('previews what is typed, trimmed, and hides the preview when it is empty', () => {
    type('  Sale Saturday  ');
    expect($('banner-preview').classList.contains('hidden')).toBe(false);
    expect($('banner-preview-text').textContent).toBe('Sale Saturday');
    type('   ');
    expect($('banner-preview').classList.contains('hidden')).toBe(true);
  });

  it('says it is live once it is on, with a message', () => {
    type('Sale Saturday');
    toggle(true);
    expect($('banner-state').textContent).toBe('Live now');
    expect($('banner-state').className).toContain(
      'text-(--status-success-text)'
    );
  });

  it('says why it is not showing: no message, switched off, expired', () => {
    toggle(true);
    expect($('banner-state').textContent).toBe(
      'Not showing: there is no message'
    );
    type('Sale Saturday');
    toggle(false);
    expect($('banner-state').textContent).toBe('Not showing: switched off');

    toggle(true);
    setExpiry('2026-11-29');
    expect($('banner-state').textContent).toBe(
      'Not showing: expired on November 29'
    );
    expect($('banner-state').className).toContain(
      'text-(--status-warning-text)'
    );
  });

  it('says when a live banner stops', () => {
    type('Sale Saturday');
    toggle(true);
    setExpiry('2026-12-02');
    expect($('banner-state').textContent).toBe(
      'Live now, stops showing on December 2'
    );
  });

  it('does nothing on a page without the banner form', () => {
    teardown();
    document.body.innerHTML = '<p>other</p>';
    expect(() => (teardown = init())).not.toThrow();
  });

  it('stops listening after teardown', () => {
    teardown();
    type('after');
    expect($('banner-count').textContent).toBe(`0 / ${MAX_BANNER_CHARS}`);
    teardown = () => {};
  });
});

describe('adminBanner, on with no message', () => {
  let teardown: () => void;

  beforeEach(() => {
    document.body.innerHTML = PAGE;
    teardown = init();
  });
  afterEach(() => {
    teardown();
    document.body.innerHTML = '';
  });

  it('stops the save while the banner is on with nothing to say', () => {
    toggle(true);
    expect(text().validationMessage).toBe(EMPTY_BANNER_MESSAGE);
    type('   ');
    expect(text().validationMessage).toBe(EMPTY_BANNER_MESSAGE);
  });

  it('lets it save once there is a message, or it is off', () => {
    toggle(true);
    type('Sale!');
    expect(text().validationMessage).toBe('');
    type('');
    toggle(false);
    expect(text().validationMessage).toBe('');
  });
});
