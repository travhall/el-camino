/**
 * Settings screens as a sheet over the screen they were opened from: from the
 * right on a tablet or desktop, from the bottom on a phone.
 *
 * A link with `data-sheet` opens its page in a frame inside a modal dialog, so
 * the page's forms and scripts work unchanged. The frame is named
 * `admin-sheet`, which is how AdminLayout knows to draw the page without its
 * header, title and bottom bar. Without JavaScript, or on a modified click, the
 * link is an ordinary link.
 *
 * Hoisted module, no inline script (see the CSP note in CLAUDE.md).
 */
import { swapLive } from './adminAutoSave';
import { hasEdits, stash } from './adminKeepEdits';

export const SHEET_NAME = 'admin-sheet';
export const DISCARD_MESSAGE =
  'Close without saving? What you typed will be lost.';

/** Long enough for the slide out, so the panel does not empty on the way. */
const REMOVE_MS = 300;

interface Options {
  reload?: () => void;
  go?: (url: string) => void;
}

export function init(
  doc: Document = document,
  {
    reload = () => window.location.reload(),
    go = (url) => window.location.assign(url),
  }: Options = {}
): () => void {
  const sheet = doc.getElementById('admin-sheet') as HTMLDialogElement | null;
  const title = doc.getElementById('admin-sheet-title');
  const body = doc.getElementById('admin-sheet-body');
  const close = doc.getElementById('admin-sheet-close');
  const help = doc.getElementById('admin-sheet-help');
  if (!sheet || !title || !body || !close || !help) return () => {};

  let frame: HTMLIFrameElement | null = null;
  /** Something was sent from the sheet, so the screen under it may be stale. */
  let sent = false;
  /** The link it was opened from, to hand focus back after a redraw. */
  let opener = { href: '', index: 0 };
  const win = doc.defaultView!;

  const openers = (href: string) => [
    ...doc.querySelectorAll<HTMLAnchorElement>(`a[data-sheet][href="${href}"]`),
  ];

  const inner = () => frame?.contentDocument ?? null;
  const mayDiscard = () => {
    const page = inner();
    return !page || !hasEdits(page) || window.confirm(DISCARD_MESSAGE);
  };
  const dismiss = () => {
    if (mayDiscard()) sheet.close();
  };

  const onLoad = (loaded: HTMLIFrameElement, url: string) => {
    if (loaded !== frame) return;
    const page = loaded.contentDocument;
    const path = loaded.contentWindow?.location.pathname;
    if (path === 'blank') return;
    // Signed out, or a page that refuses to be framed: go there properly
    if (!page?.getElementById('main-content')) {
      go(path === '/admin/login' ? path : url);
      return;
    }

    const heading =
      page.querySelector('h1')?.textContent?.trim() ?? title.textContent;
    title.textContent = heading;
    loaded.title = heading ?? '';
    help.hidden = !page.getElementById('admin-help');

    page.addEventListener('submit', () => {
      sent = true;
    });
    page.addEventListener('keydown', (event) => {
      // A dialog of the page's own takes Escape first
      if (event.key === 'Escape' && !page.querySelector('dialog[open]')) {
        event.preventDefault();
        dismiss();
      }
    });
    // A link out of the screen leaves the sheet as well
    page.addEventListener('click', (event) => {
      const link = (event.target as Element).closest?.('a[href]');
      if (!link || link.getAttribute('href')?.startsWith('#')) return;
      if (!mayDiscard()) event.preventDefault();
      else link.setAttribute('target', '_top');
    });
  };

  const open = (url: string, label: string) => {
    body.replaceChildren();
    const next = doc.createElement('iframe');
    next.name = SHEET_NAME;
    next.className = 'admin-sheet-frame';
    next.title = label;
    next.addEventListener('load', () => onLoad(next, url));
    next.src = url;
    frame = next;
    sent = false;
    title.textContent = label;
    help.hidden = true;
    body.append(next);
    sheet.showModal();
    // So that Back closes the sheet instead of leaving the screen
    if (!win.history.state?.sheetOpen) {
      win.history.pushState({ sheetOpen: true }, '');
    }
  };

  const onClick = (event: MouseEvent) => {
    const link = (event.target as Element).closest?.<HTMLAnchorElement>(
      'a[data-sheet]'
    );
    if (!link) return;
    if (event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
      return;
    event.preventDefault();
    const href = link.getAttribute('href')!;
    opener = { href, index: openers(href).indexOf(link) };
    const named = link.dataset.sheet;
    open(
      href,
      // A bare attribute reads as "" (or "true"): use the link's own words
      named && named !== 'true' ? named : (link.textContent?.trim() ?? '')
    );
  };

  const onCancel = (event: Event) => {
    event.preventDefault();
    dismiss();
  };
  // The dialog is all panel, so a click on the dialog itself is on the scrim
  const onScrim = (event: Event) => {
    if (event.target === sheet) dismiss();
  };
  const onHelp = () => {
    inner()?.querySelector<HTMLDialogElement>('#admin-help')?.showModal();
  };
  /** Redraw what the sheet may have changed, without a reload if it can be. */
  const catchUp = async () => {
    try {
      const res = await fetch(window.location.href);
      if (res.ok && swapLive(await res.text(), doc)) {
        // The link may have been redrawn, which drops focus to the page
        if (!sheet.open) openers(opener.href)[opener.index]?.focus();
        return;
      }
    } catch (err) {
      console.error('[admin] Could not redraw the screen:', err);
    }
    // Keep what is typed on the screen underneath across the reload
    stash(doc);
    reload();
  };
  const onClose = () => {
    const closed = frame;
    frame = null;
    if (sent) void catchUp();
    setTimeout(() => {
      // Removing the frame drops its own history entries first
      closed?.remove();
      if (!frame && win.history.state?.sheetOpen) win.history.back();
    }, REMOVE_MS);
  };
  const onPop = () => {
    if (!sheet.open) return;
    if (mayDiscard()) sheet.close();
    else win.history.pushState({ sheetOpen: true }, '');
  };

  doc.addEventListener('click', onClick);
  close.addEventListener('click', dismiss);
  help.addEventListener('click', onHelp);
  sheet.addEventListener('click', onScrim);
  sheet.addEventListener('cancel', onCancel);
  sheet.addEventListener('close', onClose);
  win.addEventListener('popstate', onPop);

  return () => {
    doc.removeEventListener('click', onClick);
    close.removeEventListener('click', dismiss);
    help.removeEventListener('click', onHelp);
    sheet.removeEventListener('click', onScrim);
    sheet.removeEventListener('cancel', onCancel);
    sheet.removeEventListener('close', onClose);
    win.removeEventListener('popstate', onPop);
  };
}
