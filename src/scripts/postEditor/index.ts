/**
 * The post editor page (plan 259): the body editor, the fields around it,
 * autosave, publishing, and what to do when something went wrong.
 */
import { Editor } from '@tiptap/core';
import { Selection } from '@tiptap/pm/state';
import { unlockForm } from '@/scripts/adminConfirm';
import { publishProblems } from '@/lib/posts/publish';
import type { PostContent, PostDoc } from '@/lib/posts/types';
import { parsePostContent } from '@/lib/posts/validate';
import { createAutosave, sendSave, type SaveState } from './autosave';
import { createCover } from './cover';
import { createEventForm } from './eventForm';
import { editorExtensions } from './extensions';
import { createFields } from './fields';
import { createDraft, POSTS_PAGE } from './newPost';
import { fillPhotos, insertPhotos, waitingPhotos } from './photoNode';
import { createUploads, waitingMessage, type Uploads } from './photos';
import { initToolbar, keepAboveKeyboard } from './toolbar';
import { toDoc } from './toDoc';

export function createEditor(
  el: HTMLElement,
  doc: PostDoc,
  onChange: (doc: PostDoc) => void,
  uploads?: Uploads,
  missing?: ReadonlySet<string>
): Editor {
  const editor = new Editor({
    element: el,
    extensions: editorExtensions(uploads, missing),
    content: doc,
    editorProps: {
      attributes: { class: 'post-body', 'aria-label': 'Post text' },
      // Room below the cursor for the bar fixed to the bottom.
      scrollThreshold: 112,
      scrollMargin: 112,
    },
    onUpdate: ({ editor }) => onChange(toDoc(editor.getJSON())),
  });
  // A photo or video added before the text is tapped goes at the end. Not
  // counted as a change.
  editor.view.dispatch(
    editor.state.tr
      .setSelection(Selection.atEnd(editor.state.doc))
      .setMeta('preventUpdate', true)
      .setMeta('addToHistory', false)
  );
  return editor;
}

/** What the server writes into `data-post`. */
export interface PostData {
  id: string;
  etag: string;
  kind: 'post' | 'page';
  content: PostContent;
  /** Picked Products the shop no longer has. */
  missing?: string[];
}

/** How long leaving the page waits for a save. */
const LEAVE_MS = 3000;

const message = (state: SaveState, onDevice: boolean) => {
  const kept = onDevice
    ? 'Kept on this phone.'
    : 'Not saved: keep this page open.';
  return {
    saved: 'Saved ✓',
    saving: 'Saving…',
    offline: `No connection. ${kept}`,
    'signed-out': `Signed out. Sign in, then come back.${onDevice ? '' : ' Keep this page open.'}`,
    error: `Could not save. ${kept}`,
    conflict: 'This post changed somewhere else.',
  }[state];
};

/**
 * What the box about a post changed elsewhere says of the text typed here: on
 * the phone, nowhere but the screen, or all saved (publishing was refused).
 */
const CONFLICT = {
  kept: 'It was changed on another device. What you typed here is kept on this phone.',
  lost: 'It was changed on another device. What you typed here could not be kept on this phone. Keep mine as a copy, or it is lost.',
  saved:
    'It was changed on another device, so this was not published. Nothing you typed here is waiting to be saved.',
};

/** The same content reads the same, whatever order its keys were written in. */
const written = (content: PostContent) => {
  const parsed = parsePostContent(content);
  return JSON.stringify(parsed.ok ? parsed.content : content);
};

/** Throws on a phone that blocks storage; autosave says nothing was kept. */
function deviceStorage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> {
  try {
    return window.localStorage;
  } catch {
    const blocked = () => {
      throw new Error('No storage');
    };
    return { getItem: () => null, setItem: blocked, removeItem: blocked };
  }
}

/** The "Published" panel: share and copy the address. */
function initShare(panel: HTMLElement) {
  const url = new URL(panel.dataset.postUrl!, window.location.origin).href;
  const share = panel.querySelector<HTMLButtonElement>('[data-share]');
  const copy = panel.querySelector<HTMLButtonElement>('[data-copy-link]');
  if (share) {
    share.hidden = !navigator.share;
    // Closing the share sheet rejects: nothing to say.
    share.addEventListener('click', () => {
      navigator.share({ url }).catch(() => {});
    });
  }
  copy?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(url);
      copy.textContent = 'Copied';
    } catch {
      window.prompt('Copy this address', url);
    }
  });
}

/** Returns a function that undoes what outlives the page's elements. */
export function init({
  go = (url: string) => window.location.assign(url),
  reload = () => window.location.reload(),
} = {}): () => void {
  const panel = document.querySelector<HTMLElement>('[data-post-url]');
  if (panel) initShare(panel);

  const root = document.querySelector<HTMLElement>('[data-post-editor]');
  if (!root) return () => {};
  const find = <T extends HTMLElement = HTMLElement>(selector: string) =>
    root.querySelector<T>(selector)!;
  const { id, etag, kind, content, missing } = JSON.parse(
    root.dataset.post!
  ) as PostData;

  const notice = find('[data-notice]');
  const problems = find('[data-problems]');
  const conflict = find('[data-conflict]');
  const signedOut = find('[data-signed-out]');
  const openNewer = find<HTMLButtonElement>('[data-open-newer]');
  let state: SaveState = 'saved';
  let onDevice = true;
  // The writer chose to drop or move the text: the browser must not ask too.
  let leaving = false;

  /** Opening the newer one asks first only when that loses the text. */
  function explainConflict(text: keyof typeof CONFLICT) {
    find('[data-conflict-text]').textContent = CONFLICT[text];
    if (text === 'lost') {
      openNewer.dataset.confirm =
        'Open the newer one? What you typed here is not kept anywhere and will be lost.';
      openNewer.dataset.confirmAction = 'Open the newer one';
    } else {
      delete openNewer.dataset.confirm;
    }
  }

  function show(next: SaveState, kept = onDevice) {
    find('[data-save-state]').textContent = message(next, kept);
    signedOut.hidden = next !== 'signed-out';
    conflict.hidden = next !== 'conflict';
    if (next === 'conflict') explainConflict(kept ? 'kept' : 'lost');
  }
  show(state);

  function tell(text: string) {
    notice.textContent = text;
    notice.hidden = !text;
    // Some buttons are a long way below it.
    if (text) notice.scrollIntoView?.({ block: 'nearest' });
  }

  const storage = deviceStorage();
  const autosave = createAutosave({
    id,
    etag,
    send: sendSave,
    storage,
    onState: (next, kept) => {
      state = next;
      onDevice = kept;
      show(next, kept);
    },
  });

  // ---- What is on the page -------------------------------------------------

  const current = (): PostContent => ({
    ...fields.read(),
    doc: toDoc(editor.getJSON()),
  });
  // What autosave was last given: opening a post, or a change that changes
  // nothing, must not send it.
  let last = '';
  function changed() {
    const next = current();
    const text = JSON.stringify(next);
    if (text === last) return;
    last = text;
    tell('');
    problems.hidden = true;
    autosave.change(next);
  }

  const fields = createFields(root, content, changed, () =>
    editor.commands.focus('start')
  );
  const uploads = createUploads();
  const editor = createEditor(
    find('[data-editor]'),
    content.doc,
    changed,
    uploads,
    new Set(missing)
  );
  last = JSON.stringify(current());

  // ---- Photos --------------------------------------------------------------

  const cover = createCover(
    root,
    uploads,
    () => fields.read().cover,
    fields.setCover,
    () => note()
  );
  const events = createEventForm(root, uploads, {
    added: () => fields.tickEvent(),
    closed: () => note(),
  });
  const picker = root.querySelector<HTMLInputElement>('[data-photo-file]');
  picker?.addEventListener('change', () => {
    const files = [...(picker.files ?? [])];
    // So that picking the same file again is still a change.
    picker.value = '';
    if (files.length) {
      insertPhotos(
        editor,
        files.map((file) => uploads.add(file))
      );
    }
  });

  /** Why the page should not be left or published yet. */
  const waiting = () =>
    waitingMessage(waitingPhotos(editor, uploads), cover.waiting());
  /** What was last said about photos, to take back once it is not so. */
  let said = '';
  /**
   * True, and says why, while a photo is on its way or did not make it, or an
   * event's form holds what is not in the post yet.
   */
  function held(before = ''): boolean {
    const why = events.isOpen() ? 'Save or cancel the event first.' : waiting();
    if (why) tell((said = before + why));
    return why !== null;
  }

  // A phone may drop the page without asking, and the photo with it.
  const mark = `post-uploads:${id}`;
  try {
    if (storage.getItem(mark)) {
      storage.removeItem(mark);
      tell(
        'A photo had not finished uploading when this page was last closed. Check your photos and add any that are missing.'
      );
    }
  } catch {
    // No storage: nothing was noted.
  }
  function note() {
    const why = waiting();
    if (!why && notice.textContent === said) tell('');
    try {
      if (why || events.uploading()) storage.setItem(mark, '1');
      else storage.removeItem(mark);
    } catch {
      // No storage.
    }
  }

  const photosChanged = () => {
    fillPhotos(editor, uploads);
    note();
  };
  uploads.subscribe(photosChanged);
  // Undo can bring back a photo that has since arrived, or take one away.
  editor.on('update', photosChanged);

  // Leaving by a link or a form in this tab would drop the photos.
  const stays = (event: Event) => {
    const target = event.target as Element;
    // The event form's own "Save" leaves nothing behind.
    if (target.closest?.('[data-event-form]')) return;
    if (event.type === 'click') {
      const link = target.closest?.('a[href]');
      if (
        !link ||
        link.getAttribute('target') === '_blank' ||
        link.getAttribute('href')!.startsWith('#') ||
        link.closest('[data-editor]')
      ) {
        return;
      }
    }
    if (!held()) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    // After the lock that adminConfirm may have put on in the next task.
    if (target instanceof HTMLFormElement) {
      setTimeout(() => unlockForm(target));
    }
  };
  document.addEventListener('click', stays, true);
  document.addEventListener('submit', stays, true);

  const toolbar = find('[data-toolbar]');
  initToolbar(toolbar, editor);
  const stopKeyboard = keepAboveKeyboard(toolbar);

  // ---- Saving at the moments a phone may drop the page ----------------------

  const flush = () => void autosave.flush();
  document.addEventListener('visibilitychange', flush);
  window.addEventListener('pagehide', flush);
  window.addEventListener('online', flush);

  /** Waits for what was typed to be saved. False if it could not be. */
  async function settle(): Promise<boolean> {
    // More than once: typing during a save leaves something to send.
    for (let attempt = 0; attempt < 3; attempt++) {
      await autosave.flush();
      if (state !== 'saving') break;
    }
    return state === 'saved';
  }
  const why = () => message(state, onDevice);

  /** Leaving now would lose what was typed: not on the server, nor here. */
  const unsafe = () => !leaving && state !== 'saved' && !onDevice;
  function whyStay() {
    if (state === 'saving') {
      return 'Still saving, and this phone could not keep a copy. Wait a moment.';
    }
    if (state === 'conflict') {
      return 'What you typed is not kept on this phone. Keep mine as a copy first.';
    }
    return why();
  }
  const guard = (event: BeforeUnloadEvent) => {
    if (unsafe() || (!leaving && (waiting() || events.dirty()))) {
      event.preventDefault();
    }
  };
  window.addEventListener('beforeunload', guard);

  // ---- Unsaved text from an earlier visit ----------------------------------

  const banner = find('[data-recovered]');
  let older = false;
  function offer() {
    let copy = autosave.recovered();
    // Saved after all, and only the answer was lost.
    while (copy && written(copy) === written(current())) {
      autosave.discardRecovered();
      copy = autosave.recovered();
    }
    banner.hidden = !copy;
    find('[data-recovered-text]').textContent = older
      ? 'There is also an older unsaved copy on this phone. Restoring it replaces what is in the editor.'
      : 'There is unsaved text on this phone from before. Restoring it replaces what is in the editor.';
  }
  find('[data-restore]').addEventListener('click', () => {
    const copy = autosave.recovered();
    if (!copy || held()) return;
    fields.write(copy);
    cover.draw();
    editor.commands.setContent(copy.doc, { emitUpdate: false });
    last = JSON.stringify(current());
    autosave.change(copy);
    autosave.discardRecovered();
    older = true;
    tell('');
    offer();
  });
  find('[data-discard-recovered]').addEventListener('click', () => {
    autosave.discardRecovered();
    tell('');
    older = true;
    offer();
  });
  offer();

  // ---- A post changed on another device ------------------------------------

  openNewer.addEventListener('click', () => {
    if (held()) return;
    leaving = true;
    reload();
  });
  find<HTMLButtonElement>('[data-keep-copy]').addEventListener(
    'click',
    async (event) => {
      const button = event.currentTarget as HTMLButtonElement;
      if (held()) return;
      button.disabled = true;
      try {
        const copy = await createDraft(current());
        leaving = true;
        go(`${POSTS_PAGE}/${copy}`);
      } catch (failure) {
        button.disabled = false;
        tell((failure as Error).message);
      }
    }
  );

  // ---- Publishing ----------------------------------------------------------

  const publish = find<HTMLButtonElement>('[data-publish]');
  const confirmed = find<HTMLButtonElement>('[data-publish-confirmed]');
  const label = publish.textContent!.trim();
  // A photo, Product or event picked while the publish is on its way would be
  // left behind.
  const whileSending = [
    publish,
    ...root.querySelectorAll<HTMLButtonElement | HTMLInputElement>(
      '[data-command="photo"], [data-command="product"], ' +
        '[data-command="event"], [data-photo-file], ' +
        '[data-cover-pick], [data-cover-file]'
    ),
  ];
  const lock = (on: boolean) => {
    for (const control of whileSending) control.disabled = on;
    events.lock(on);
  };

  function list(found: string[]) {
    problems.replaceChildren(
      ...found.map((problem) => {
        const item = document.createElement('li');
        item.textContent = problem;
        return item;
      })
    );
    problems.hidden = false;
  }

  publish.addEventListener('click', async () => {
    tell('');
    problems.hidden = true;
    if (held('Not published. ')) return;
    // The recovered text may be newer than the draft that would go live.
    if (!banner.hidden) {
      return tell('Not published. Restore or discard the unsaved text first.');
    }
    publish.disabled = true;
    const ready = await settle();
    publish.disabled = false;
    if (!ready) return tell(`Not published. ${why()}`);
    // One may have been picked while that saved.
    if (held('Not published. ')) return;

    const { blocking, warnings } = publishProblems(current());
    if (blocking.length) return list(blocking);

    const ask = confirmed.dataset;
    ask.confirm =
      label === 'Publish' ? 'Publish this post?' : 'Publish your changes?';
    ask.confirmAction = label;
    // A legal page has no cover to miss. The dialog shows a warning while the
    // field named here is empty, which for a button it always is.
    if (kind === 'post' && warnings.length) {
      ask.confirmWarnIfEmpty = 'cover';
      ask.confirmWarning = warnings.join('. ');
    } else {
      delete ask.confirmWarnIfEmpty;
      delete ask.confirmWarning;
    }
    // adminConfirm asks, then clicks it again.
    confirmed.click();
  });

  async function send() {
    if (held('Not published. ')) return;
    lock(true);
    const form = new FormData();
    form.set('id', id);
    form.set('etag', autosave.etag());
    let response: Response;
    try {
      response = await fetch('/api/admin/post-publish', {
        method: 'POST',
        headers: { Accept: 'application/json' },
        body: form,
      });
    } catch {
      lock(false);
      return tell(
        'No connection. Reload the page to see whether it was published.'
      );
    }
    const body = await response.json().catch(() => null);
    if (response.ok && body?.ok) {
      const behind = body.indexed === false ? '&unlisted=1' : '';
      return go(`${POSTS_PAGE}/${id}?published=1${behind}`);
    }
    lock(false);
    if (response.status === 409) {
      show('conflict');
      // It was saved before asking, but the writer may have typed since.
      explainConflict(state === 'saved' ? 'saved' : onDevice ? 'kept' : 'lost');
    } else if (response.status === 401) show('signed-out');
    else if (body?.problems?.length) list(body.problems);
    else tell(body?.message ?? 'That could not be published. Try again.');
  }
  confirmed.addEventListener('click', () => void send());

  // ---- Leaving the editor --------------------------------------------------

  // Discard, unpublish, delete and restoring a version. adminConfirm has asked
  // by the time this runs.
  for (const form of root.querySelectorAll<HTMLFormElement>(
    'form[data-post-action]'
  )) {
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      await settle();
      if (state === 'offline' || state === 'signed-out') {
        tell(why());
        // After the lock that adminConfirm puts on in the next task.
        setTimeout(() => unlockForm(form));
        return;
      }
      if (held()) return void setTimeout(() => unlockForm(form));
      form.querySelector<HTMLInputElement>('input[name="etag"]')!.value =
        autosave.etag();
      form.submit();
    });
  }

  const preview = root.querySelector<HTMLAnchorElement>('a[data-preview]');
  preview?.addEventListener('click', async (event) => {
    event.preventDefault();
    tell('');
    // The preview shows what the server has.
    if (!(await settle())) return tell(why());
    if (!held()) go(preview.getAttribute('href')!);
  });

  const back = find<HTMLAnchorElement>('a[data-back]');
  back.addEventListener('click', async (event) => {
    event.preventDefault();
    await Promise.race([
      autosave.flush(),
      new Promise((resolve) => setTimeout(resolve, LEAVE_MS)),
    ]);
    if (unsafe()) return tell(whyStay());
    if (held()) return;
    go(back.getAttribute('href')!);
  });

  return () => {
    document.removeEventListener('visibilitychange', flush);
    window.removeEventListener('pagehide', flush);
    window.removeEventListener('online', flush);
    window.removeEventListener('beforeunload', guard);
    document.removeEventListener('click', stays, true);
    document.removeEventListener('submit', stays, true);
    cover.stop();
    events.stop();
    stopKeyboard();
    editor.destroy();
  };
}
