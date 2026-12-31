// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { init } from '../sideRail';

function screen(wide: boolean) {
  const listeners: (() => void)[] = [];
  const media = {
    matches: wide,
    addEventListener: (_: string, listener: () => void) =>
      listeners.push(listener),
  };
  const resize = (next: boolean) => {
    media.matches = next;
    for (const listener of listeners) listener();
  };
  return { media: media as unknown as MediaQueryList, resize };
}

const page = () => {
  document.body.innerHTML = `
    <div id="main">
      <p data-rail id="bar"></p>
      <h1></h1>
      <p data-rail id="settings"></p>
    </div>
    <aside data-editor-rail></aside>`;
};
const ids = (selector: string) =>
  [...document.querySelector(selector)!.children].map(
    (child) => child.id || child.localName
  );

describe('the editor side rail', () => {
  it('takes the controls on a wide screen and gives them back', () => {
    page();
    const { media, resize } = screen(true);
    init(media);
    expect(ids('aside')).toEqual(['bar', 'settings']);

    resize(false);
    expect(ids('#main')).toEqual(['bar', 'h1', 'settings']);

    resize(true);
    expect(ids('aside')).toEqual(['bar', 'settings']);
  });

  it('leaves a narrow screen as it was drawn', () => {
    page();
    init(screen(false).media);
    expect(ids('#main')).toEqual(['bar', 'h1', 'settings']);
    expect(ids('aside')).toEqual([]);
  });

  it('does nothing on a page with no rail', () => {
    document.body.innerHTML = '<p data-rail></p>';
    expect(() => init(screen(true).media)).not.toThrow();
  });
});
