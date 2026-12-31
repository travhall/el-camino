// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { init, DISCARD_MESSAGE, SHEET_NAME } from '../adminSheet';

const PAGE = `
  <form data-keep="Banner"><input type="text" name="text" value="" /></form>
  <a id="banner" href="#banner" data-sheet="Announcement banner">Edit</a>
  <a id="info" href="#info" data-sheet="true">Shop info</a>
  <a id="plain" href="#plain">Plain</a>
  <dialog id="admin-sheet">
    <h2 id="admin-sheet-title"></h2>
    <button id="admin-sheet-help" hidden>Help</button>
    <button id="admin-sheet-close">Close</button>
    <div id="admin-sheet-body"></div>
  </dialog>`;

const el = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T;
const sheet = () => el<HTMLDialogElement>('admin-sheet');
const frame = () => sheet().querySelector('iframe')!;

/** Stands in for the page the frame loaded. */
function load(html: string, path = '/admin/storefront/banner') {
  const page = document.implementation.createHTMLDocument();
  page.body.innerHTML = html;
  Object.defineProperty(frame(), 'contentDocument', {
    configurable: true,
    value: page,
  });
  Object.defineProperty(frame(), 'contentWindow', {
    configurable: true,
    value: { location: { pathname: path } },
  });
  frame().dispatchEvent(new Event('load'));
  return page;
}

const SCREEN = `
  <main id="main-content">
    <h1> Banner </h1>
    <form method="post"><input type="text" name="text" value="" /></form>
    <a href="/admin/activity">Activity</a>
  </main>
  <dialog id="admin-help"></dialog>`;

const reload = vi.fn();
const go = vi.fn();
let off: () => void;

beforeEach(() => {
  // Frames are filled by `load` below: happy-dom must not fetch them
  vi.spyOn(HTMLIFrameElement.prototype, 'src', 'set').mockImplementation(
    function (this: HTMLIFrameElement, url: string) {
      this.dataset.src = url;
    }
  );
  vi.useFakeTimers();
  document.body.innerHTML = PAGE;
  sessionStorage.clear();
  off = init(document, { reload, go });
});

afterEach(() => {
  off();
  vi.useRealTimers();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe('opening', () => {
  it('puts the linked page in a named frame and titles it', () => {
    el('banner').click();

    expect(sheet().open).toBe(true);
    expect(frame().name).toBe(SHEET_NAME);
    expect(frame().dataset.src).toBe('#banner');
    expect(el('admin-sheet-title').textContent).toBe('Announcement banner');

    load(SCREEN);
    expect(el('admin-sheet-title').textContent).toBe('Banner');
    expect(el('admin-sheet-help').hidden).toBe(false);
  });

  it("uses the link's words when the attribute is bare", () => {
    el('info').click();
    expect(el('admin-sheet-title').textContent).toBe('Shop info');
  });

  it('leaves other links and modified clicks alone', () => {
    el('plain').click();
    el('banner').dispatchEvent(
      new MouseEvent('click', {
        bubbles: true,
        cancelable: true,
        metaKey: true,
      })
    );
    expect(sheet().open).toBe(false);
  });

  it('goes to the page itself when what loaded is not an admin screen', () => {
    el('banner').click();
    load('<p>Refused</p>');
    expect(go).toHaveBeenCalledWith('#banner');

    load('<form></form>', '/admin/login');
    expect(go).toHaveBeenCalledWith('/admin/login');
  });
});

describe('closing', () => {
  it('closes, then drops the frame once it has slid away', () => {
    el('banner').click();
    load(SCREEN);
    el('admin-sheet-close').click();

    expect(sheet().open).toBe(false);
    vi.runAllTimers();
    expect(sheet().querySelector('iframe')).toBeNull();
    expect(reload).not.toHaveBeenCalled();
  });

  it('closes on Escape and on the scrim', () => {
    el('banner').click();
    const page = load(SCREEN);
    page.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(sheet().open).toBe(false);

    el('banner').click();
    sheet().click();
    expect(sheet().open).toBe(false);
  });

  it('asks before losing what was typed', () => {
    const confirm = vi.fn().mockReturnValue(false);
    window.confirm = confirm;
    el('banner').click();
    const page = load(SCREEN);
    page.querySelector('input')!.value = 'Jam';

    el('admin-sheet-close').click();
    expect(confirm).toHaveBeenCalledWith(DISCARD_MESSAGE);
    expect(sheet().open).toBe(true);

    confirm.mockReturnValue(true);
    el('admin-sheet-close').click();
    expect(sheet().open).toBe(false);
  });

  it('redraws the screen underneath after a save', async () => {
    document.body.insertAdjacentHTML(
      'afterbegin',
      '<p data-live="site">Off</p>'
    );
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        text: async () => '<p data-live="site">On</p>',
      })
    );
    el('banner').click();
    load(SCREEN)
      .querySelector('form')!
      .dispatchEvent(new Event('submit', { bubbles: true }));
    el('admin-sheet-close').click();

    await vi.waitFor(() =>
      expect(document.querySelector('[data-live]')!.textContent).toBe('On')
    );
    expect(reload).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('reloads when it cannot redraw, keeping what was typed', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    document.querySelector('input')!.value = 'Half written';
    el('banner').click();
    const page = load(SCREEN);
    page
      .querySelector('form')!
      .dispatchEvent(new Event('submit', { bubbles: true }));
    el('admin-sheet-close').click();

    await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce());
    expect(Object.values({ ...sessionStorage }).join()).toContain(
      'Half written'
    );
    vi.unstubAllGlobals();
  });

  it('closes on Back, unless what was typed is wanted', () => {
    const confirm = vi.fn().mockReturnValue(false);
    window.confirm = confirm;
    el('banner').click();
    expect(history.state).toEqual({ sheetOpen: true });
    const page = load(SCREEN);
    page.querySelector('input')!.value = 'Jam';

    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(sheet().open).toBe(true);

    confirm.mockReturnValue(true);
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(sheet().open).toBe(false);
  });

  it('gives focus back to the link after redrawing it', async () => {
    const block =
      '<div data-live="site"><a href="#h" data-sheet="Hours">Hours</a></div>';
    document.body.insertAdjacentHTML('afterbegin', block);
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: true, text: async () => block })
    );
    const before = document.querySelector<HTMLElement>('[href="#h"]')!;
    before.click();
    load(SCREEN)
      .querySelector('form')!
      .dispatchEvent(new Event('submit', { bubbles: true }));
    el('admin-sheet-close').click();

    await vi.waitFor(() => {
      const after = document.querySelector('[href="#h"]');
      expect(after).not.toBe(before);
      expect(document.activeElement).toBe(after);
    });
    vi.unstubAllGlobals();
  });

  it('sends a link out of the screen to the whole window', () => {
    el('banner').click();
    const page = load(SCREEN);
    const link = page.querySelector('a')!;
    link.click();
    expect(link.getAttribute('target')).toBe('_top');
  });
});
