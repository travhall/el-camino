/**
 * An order list beside its open order (from tablet width), or the open order
 * over the whole screen (phone). The rows stay the same `<details>` that
 * adminOrderList runs; this only decides which is open. Layout is in admin.css
 * under `.has-pane`; without this script an order opens under its row.
 */
const WIDE = '(min-width: 48rem)';

export function init(doc: Document = document): () => void {
  const list = doc.getElementById('orders-list');
  if (!list) return () => {};
  const win = doc.defaultView!;
  const wide = win.matchMedia(WIDE);

  const rows = () => [
    ...list.querySelectorAll<HTMLDetailsElement>('details.order-row'),
  ];
  const shown = (row: HTMLElement) => row.style.display !== 'none';
  const openRow = () => rows().find((r) => r.open);

  /** What was made unreachable while an order covers the phone's screen. */
  let held: HTMLElement[] = [];
  function release() {
    for (const el of held) el.removeAttribute('inert');
    held = [];
  }
  /** Keep focus in the covering order. Dialogs and the toast stay reachable. */
  function contain(detail: HTMLElement) {
    release();
    for (let el = detail; el !== doc.body; el = el.parentElement!) {
      for (const other of el.parentElement!.children) {
        if (other === el || other.matches('dialog, script, #admin-toast'))
          continue;
        if (other.hasAttribute('inert')) continue;
        other.setAttribute('inert', '');
        held.push(other as HTMLElement);
      }
    }
  }

  list.classList.add('has-pane');
  // One open at a time
  for (const row of rows()) row.setAttribute('name', 'order');

  /** Beside the list there is always one open, when there is one to open. */
  function keepOneOpen(preferred?: HTMLDetailsElement) {
    const current = openRow();
    if (current && !shown(current)) current.open = false;
    if (!wide.matches || openRow()) return;
    const next =
      preferred?.isConnected && shown(preferred)
        ? preferred
        : rows().find(shown);
    if (next) next.open = true;
  }

  /** Leave the phone's full screen order: undo the history entry it added. */
  function close() {
    if (win.history.state?.orderOpen) win.history.back();
    else onPop();
  }

  function onPop() {
    const row = openRow();
    if (!row || wide.matches) return;
    release();
    row.open = false;
    row.querySelector('summary')?.focus();
  }

  const onToggle = (event: Event) => {
    const row = event.target as HTMLDetailsElement;
    if (!row.matches?.('.order-row')) return;
    const detail = row.querySelector<HTMLElement>('.order-detail');
    if (!detail) return;
    if (row.open && !wide.matches && row.hasAttribute('name')) {
      detail.setAttribute('role', 'dialog');
      detail.setAttribute('aria-modal', 'true');
      detail.setAttribute('aria-label', `Order for ${row.dataset.name}`);
      if (!win.history.state?.orderOpen) {
        win.history.pushState({ orderOpen: true }, '');
      }
      contain(detail);
      detail.querySelector<HTMLElement>('[data-order-close]')?.focus();
    } else {
      // Another row closing must not free the order that is covering the screen
      if (detail.hasAttribute('aria-modal')) release();
      for (const name of ['role', 'aria-modal', 'aria-label']) {
        detail.removeAttribute(name);
      }
    }
  };

  const onClick = (event: Event) => {
    const target = event.target as Element;
    if (target.closest('[data-order-close]')) return close();
    // Pressing the order already beside the list keeps it there
    const summary = target.closest('.order-row > summary');
    if (summary && wide.matches) {
      const row = summary.parentElement as HTMLDetailsElement;
      if (row.open) event.preventDefault();
    }
  };

  const onKey = (event: KeyboardEvent) => {
    // A confirm dialog on top takes Escape for itself
    if (event.key !== 'Escape' || wide.matches || !openRow()) return;
    if (!doc.querySelector('dialog[open]')) close();
  };

  // Rows leave when an order is finished or hidden, and hide as a search is typed
  const observer = new win.MutationObserver((records) => {
    let preferred: HTMLDetailsElement | undefined;
    let removed = false;
    for (const record of records) {
      for (const node of record.removedNodes) {
        if (node.isConnected || !(node instanceof win.HTMLElement)) continue;
        if (!node.matches('.order-row')) continue;
        removed = true;
        preferred = [record.nextSibling, record.previousSibling].find(
          (n): n is HTMLDetailsElement =>
            n instanceof win.HTMLElement && n.matches('.order-row')
        );
      }
    }
    if (removed && !wide.matches && !openRow()) {
      release();
      close();
    }
    keepOneOpen(preferred);
  });
  observer.observe(list, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['style'],
  });

  // A slip for every order showing: all open at once, which `name` forbids
  let before: HTMLDetailsElement | undefined;
  let dark = false;
  const root = doc.documentElement;
  const onBeforePrint = () => {
    before = openRow();
    // Paper: rows in one column, dark text
    list.classList.remove('has-pane');
    dark = root.classList.contains('dark');
    root.classList.remove('dark');
    for (const row of rows()) {
      row.removeAttribute('name');
      row.open = shown(row);
    }
  };
  const onAfterPrint = () => {
    list.classList.add('has-pane');
    root.classList.toggle('dark', dark);
    for (const row of rows()) {
      row.open = row === before;
      row.setAttribute('name', 'order');
    }
    keepOneOpen();
  };
  const onPrint = (event: Event) => {
    if ((event.target as Element).closest('[data-print-slips]')) win.print();
  };

  const onWide = () => {
    // Beside the list nothing is covered
    if (wide.matches) release();
    keepOneOpen();
  };
  // `toggle` does not bubble
  list.addEventListener('toggle', onToggle, true);
  list.addEventListener('click', onClick);
  doc.addEventListener('keydown', onKey);
  win.addEventListener('popstate', onPop);
  win.addEventListener('beforeprint', onBeforePrint);
  win.addEventListener('afterprint', onAfterPrint);
  doc.addEventListener('click', onPrint);
  wide.addEventListener('change', onWide);
  keepOneOpen();

  return () => {
    observer.disconnect();
    list.removeEventListener('toggle', onToggle, true);
    list.removeEventListener('click', onClick);
    doc.removeEventListener('keydown', onKey);
    win.removeEventListener('popstate', onPop);
    win.removeEventListener('beforeprint', onBeforePrint);
    win.removeEventListener('afterprint', onAfterPrint);
    doc.removeEventListener('click', onPrint);
    wide.removeEventListener('change', onWide);
    release();
    list.classList.remove('has-pane');
  };
}
