/**
 * The post editor page (plan 259): the body editor, the fields around it,
 * autosave, publishing, and what to do when something went wrong.
 */
import { Editor } from '@tiptap/core';
import { Selection } from '@tiptap/pm/state';
import { unlockForm } from '@/scripts/adminConfirm';
import { showToast } from '@/scripts/adminToast';
import { postStatus, publishProblems } from '@/lib/posts/publish';
import { docLines } from '@/lib/posts/text';
import type { PostContent, PostDoc } from '@/lib/posts/types';
import { parsePostContent } from '@/lib/posts/validate';
import { createAutosave, sendSave, type SaveState } from './autosave';
import { createCover } from './cover';
import { createEventForm } from './eventForm';
import { resumeEvent } from './eventNode';
import { createKeptEvents } from './keptEvents';
import { editorExtensions } from './extensions';
import { createFields } from './fields';
import { createDraft, POSTS_PAGE } from './newPost';
import { fillPhotos, insertPhotos, waitingPhotos } from './photoNode';
import { createUploads, waitingMessage, type Uploads } from './photos';
import { initToolbar, keepAboveKeyboard } from './toolbar';
import { toDoc } from './toDoc';
import {
  fillVideos,
  insertVideo,
  stopRemovedVideos,
  waitingVideos,
} from './videoNode';
import {
  checkClip,
  createVideoUploads,
  type VideoUploads,
} from './videoUpload';

export function createEditor(
  el: HTMLElement,
  doc: PostDoc,
  onChange: (doc: PostDoc) => void,
  uploads?: Uploads,
  missing?: ReadonlySet<string>,
  videos?: VideoUploads
): Editor {
  const editor = new Editor({
    element: el,
    extensions: editorExtensions(uploads, missing, videos),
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
  /** What is on the site, if anything is. */
  published?: PostContent | null;
  /** Picked Products the shop no longer has. */
  missing?: string[];
  /** No published post is picked for the big card. */
  noPick?: boolean;
  /** The last publish did not reach the list: publishing again mends it. */
  unlisted?: boolean;
}

/** How long leaving the page waits for a save. */
const LEAVE_MS = 3000;
/** A publish left hanging is given up, and asked again. */
const PUBLISH_MS = 30_000;
const ASK_AGAIN_MS = 2000;

const pause = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

const message = (state: SaveState, onDevice: boolean, detail?: string) => {
  const kept = onDevice
    ? 'Kept on this phone.'
    : 'Not saved: keep this page open.';
  return {
    saved: 'Saved ✓',
    saving: 'Saving…',
    offline: `No connection. ${kept}`,
    'signed-out': `Signed out. Sign in, then come back.${onDevice ? '' : ' Keep this page open.'}`,
    error: `Could not save. ${detail ? `${detail.replace(/\.$/, '')}. ` : ''}${kept}`,
    conflict: 'This post changed somewhere else.',
  }[state];
};

/** After a publish got no answer, a refusal cannot say it did not happen. */
const MAY_BE_LIVE = 'It may have been published: check the post.';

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
/** In place of `saved` above, after a publish that got no answer. */
const SAVED_MAY_BE_LIVE =
  'It was changed on another device. Nothing you typed here is waiting to be saved.';
/**
 * A policy page is not kept as a copy, which would be a news post holding
 * policy text. The phone has it, or he copies it.
 */
const PAGE_CONFLICT: typeof CONFLICT = {
  kept: 'It was changed on another device. What you typed here is kept on this phone: open the newer one and it is offered back.',
  lost: 'It was changed on another device. What you typed here could not be kept on this phone. Copy my text, or it is lost.',
  saved: CONFLICT.saved,
};

/** "Mar 3, 2:10 PM", by the shop's clock, as the list of versions is. */
const stamp = (at: number) =>
  new Date(at)
    .toLocaleString('en-US', {
      timeZone: 'America/Chicago',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    })
    .replace(/\u202f/g, ' ');

/**
 * The server's answer to a publish; null if none came, which says nothing
 * about whether it happened.
 */
async function askToPublish(form: FormData) {
  try {
    const response = await fetch('/api/admin/post-publish', {
      method: 'POST',
      headers: { Accept: 'application/json' },
      body: form,
      signal: AbortSignal.timeout?.(PUBLISH_MS), // Missing on old phones.
    });
    const body = await response.json().catch(() => null);
    // A gateway's error page: it may have gone through all the same.
    if (!body && (response.ok || response.status >= 500)) return null;
    return { response, body };
  } catch {
    return null;
  }
}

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
  const url = new URL(panel.dataset.postUrl ?? '', window.location.origin).href;
  const share = panel.querySelector<HTMLButtonElement>('[data-share]');
  const copy = panel.querySelector<HTMLButtonElement>('[data-copy-link]');
  panel
    .querySelector('[data-published-close]')
    ?.addEventListener('click', () => panel.remove());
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
  openTab = (name: string) => window.open('', name),
} = {}): () => void {
  const panel = document.querySelector<HTMLElement>('[data-published]');
  if (panel) initShare(panel);

  const root = document.querySelector<HTMLElement>('[data-post-editor]');
  if (!root) return () => {};
  const find = <T extends HTMLElement = HTMLElement>(selector: string) =>
    root.querySelector<T>(selector)!;
  const data = JSON.parse(root.dataset.post!) as PostData;
  const { id, etag, kind, content, missing, noPick } = data;
  const wording = kind === 'page' ? PAGE_CONFLICT : CONFLICT;

  const notice = find('[data-notice]');
  const problems = find('[data-problems]');
  const conflict = find('[data-conflict]');
  const signedOut = find('[data-signed-out]');
  const openNewer = find<HTMLButtonElement>('[data-open-newer]');
  const keepCopy = find<HTMLButtonElement>('[data-keep-copy]');
  const copyMine = root.querySelector<HTMLButtonElement>('[data-copy-text]');
  keepCopy.hidden = kind === 'page';
  if (copyMine) copyMine.hidden = kind !== 'page';
  const banner = find('[data-recovered]');
  const restore = find<HTMLButtonElement>('[data-restore]');
  const keepRecovered = root.querySelector<HTMLButtonElement>(
    '[data-keep-recovered]'
  );
  const publish = find<HTMLButtonElement>('[data-publish]');
  let label = publish.textContent!.trim();
  let published = data.published ?? null;
  /** What was last sent to be published. */
  let meant: PostContent | null = null;
  /** A publish got no answer, and nothing since has shown whether it landed. */
  let unsure = false;
  const notPublished = () => (unsure ? MAY_BE_LIVE : 'Not published.');
  let state: SaveState = 'saved';
  let detail: string | undefined;
  let onDevice = true;
  // The writer chose to drop or move the text: the browser must not ask too.
  let leaving = false;

  /** Opening the newer one asks first only when that loses the text. */
  function explainConflict(text: keyof typeof CONFLICT) {
    let said = wording[text];
    if (unsure) {
      said = `${text === 'saved' ? SAVED_MAY_BE_LIVE : said} ${MAY_BE_LIVE}`;
    }
    find('[data-conflict-text]').textContent = said;
    if (text === 'lost') {
      openNewer.dataset.confirm =
        'Open the newer one? What you typed here is not kept anywhere and will be lost.';
      openNewer.dataset.confirmAction = 'Open the newer one';
    } else {
      delete openNewer.dataset.confirm;
    }
  }

  function show(next: SaveState, kept = onDevice) {
    find('[data-save-state]').textContent = message(next, kept, detail);
    signedOut.hidden = next !== 'signed-out';
    conflict.hidden = next !== 'conflict';
    if (next === 'conflict') explainConflict(kept ? 'kept' : 'lost');
  }

  function tell(text: string) {
    notice.textContent = text;
    notice.hidden = !text;
    // Some buttons are a long way below it.
    if (text) notice.scrollIntoView?.({ block: 'nearest' });
  }

  /** A publish is being readied or sent. */
  let sending = false;
  /** Publishing now would put nothing new on the site. */
  let idle = false;
  const preview = root.querySelector<HTMLAnchorElement>('a[data-preview]');
  const draftPreview = preview?.getAttribute('href') ?? '';
  const arm = () => {
    publish.disabled = sending || idle;
  };

  /** With nothing changed there is nothing to preview, only the page to see. */
  function offerView(view: boolean) {
    if (!preview?.dataset.view) return;
    preview.textContent = view ? 'View on site' : 'Preview';
    preview.setAttribute('href', view ? preview.dataset.view : draftPreview);
    if (view) preview.target = '_blank';
    else preview.removeAttribute('target');
  }

  function drawStatus(shown: PostContent) {
    const changed = published === null || written(shown) !== written(published);
    idle =
      published === null
        ? publishProblems(shown).blocking.length > 1
        : !changed && !unsure && !data.unlisted;
    arm();
    for (const control of root!.querySelectorAll<HTMLElement>(
      '[data-when-changed]'
    )) {
      control.hidden = published === null || !changed;
    }
    offerView(published !== null && !changed);
    const status = root!.querySelector('[data-post-status]');
    if (!status) return;
    const [lead, tail] = postStatus(published !== null, changed).split(' · ');
    // Two parts, so a phone can show only the second.
    const part = (name: string, text: string) => {
      const span = document.createElement('span');
      span.className = `post-editor-${name}`;
      span.textContent = text;
      return span;
    };
    if (tail) {
      status.replaceChildren(part('lead', `${lead} · `), part('tail', tail));
    } else {
      status.textContent = lead;
    }
    status.toggleAttribute('data-live', published !== null);
  }
  drawStatus(content);

  const storage = deviceStorage();
  const autosave = createAutosave({
    id,
    etag,
    send: sendSave,
    storage,
    onState: (next, kept, why) => {
      state = next;
      detail = why;
      onDevice = kept;
      show(next, kept);
      // A save moves the draft on from under a copy being offered.
      if (next === 'saved' && !banner.hidden) describeCopy();
    },
    // The answer to a publish was lost, and this is the first word of it.
    onPublished: () => {
      if (!meant) return;
      unsure = false;
      published = meant;
      label = 'Publish changes';
      publish.textContent = label;
      drawStatus(current());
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
    // Said once: after the next change it is only in the way.
    document.querySelector('[data-published]')?.remove();
    tell('');
    problems.hidden = true;
    drawStatus(next);
    autosave.change(next);
  }

  const fields = createFields(
    root,
    content,
    changed,
    () => editor.commands.focus('start'),
    tell
  );
  const uploads = createUploads();
  // Their own line: a long clip must not hold the photos up.
  const videos = createVideoUploads();
  const editor = createEditor(
    find('[data-editor]'),
    content.doc,
    changed,
    uploads,
    new Set(missing),
    videos
  );
  last = JSON.stringify(current());

  // ---- Photos and clips ----------------------------------------------------

  const cover = createCover(
    root,
    uploads,
    () => fields.read().cover,
    fields.setCover,
    () => note()
  );
  const kept = createKeptEvents(id, storage);
  const events = createEventForm(root, uploads, kept, {
    added: () => fields.tickEvent(),
    closed: () => {
      note();
      offerEvent();
    },
  });

  // An event typed in the form that never reached the post.
  const eventBanner = root.querySelector<HTMLElement>('[data-event-kept]');
  function offerEvent() {
    if (!eventBanner) return;
    const found = kept.newest();
    eventBanner.hidden = !found || events.isOpen();
    if (!found) return;
    const name = found[1].name.trim();
    find('[data-event-kept-text]').textContent =
      `You had not saved ${name ? `the event “${name}”` : 'an event'}. It is not in the post.`;
  }
  eventBanner
    ?.querySelector('[data-event-kept-open]')
    ?.addEventListener('click', () => {
      const found = kept.newest();
      if (found) resumeEvent(editor, found[0]);
    });
  eventBanner
    ?.querySelector('[data-event-kept-drop]')
    ?.addEventListener('click', () => {
      const found = kept.newest();
      if (found) kept.drop(found[0]);
      offerEvent();
    });
  offerEvent();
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

  // Dismissing the picker changes nothing, so only a choice is heard.
  const clip = root.querySelector<HTMLInputElement>('[data-video-file]');
  clip?.addEventListener('change', () => {
    const file = clip.files?.[0];
    // So that picking the same file again is still a change.
    clip.value = '';
    if (!file) return;
    const refused = checkClip(file);
    if (refused) return tell(refused);
    // What was said of the last file picked is no longer so.
    tell('');
    insertVideo(editor, videos.add(file));
  });

  const nothing = { busy: 0, failed: 0 };
  const photosWaiting = () =>
    waitingMessage(
      waitingPhotos(editor, uploads),
      cover.waiting(),
      cover.unreadable()
    );
  const videosWaiting = () =>
    waitingMessage(nothing, null, false, waitingVideos(editor, videos));
  /** Why the page should not be left or published yet. */
  const waiting = () =>
    waitingMessage(
      waitingPhotos(editor, uploads),
      cover.waiting(),
      cover.unreadable(),
      waitingVideos(editor, videos)
    );
  /** What was last said about uploads, to take back once it is not so. */
  let said = '';
  /**
   * True, and says why, while a photo or clip is on its way or did not make it,
   * or an event's form holds what is not in the post yet.
   */
  function held(before = ''): boolean {
    const why = events.isOpen() ? 'Save or cancel the event first.' : waiting();
    if (why) tell((said = before + why));
    return why !== null;
  }

  // A phone may drop the page without asking, and the upload with it.
  const marks = [
    {
      key: `post-uploads:${id}`,
      on: () => photosWaiting() !== null || events.uploading(),
      lost: 'A photo had not finished uploading when this page was last closed. Check your photos and add any that are missing.',
    },
    {
      key: `post-video-uploads:${id}`,
      on: () => videosWaiting() !== null,
      lost: 'A video had not finished uploading when this page was last closed. Check your post and add it again if it is missing.',
    },
  ];
  try {
    const lost = marks.filter(({ key }) => storage.getItem(key));
    for (const { key } of lost) storage.removeItem(key);
    if (lost.length) tell(lost.map((one) => one.lost).join(' '));
  } catch {
    // No storage: nothing was noted.
  }
  function note() {
    if (!waiting() && notice.textContent === said) tell('');
    try {
      for (const { key, on } of marks) {
        if (on()) storage.setItem(key, '1');
        else storage.removeItem(key);
      }
    } catch {
      // No storage.
    }
  }

  const uploadsChanged = () => {
    fillPhotos(editor, uploads);
    fillVideos(editor, videos);
    note();
  };
  uploads.subscribe(uploadsChanged);
  videos.subscribe(uploadsChanged);
  // Undo can bring back a file that has since arrived, or take one away.
  editor.on('update', uploadsChanged);
  const forgetRemoved = stopRemovedVideos(editor, videos);

  // Leaving by a link or a form in this tab would drop the uploads.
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

  const why = () => message(state, onDevice, detail);
  /**
   * Waits for what was typed to be saved. Null once it is, else why not: it
   * could not be, or a tag still in its box could not be added.
   */
  async function settle(): Promise<string | null> {
    const refused = fields.commitTags();
    // More than once: typing during a save leaves something to send.
    for (let attempt = 0; attempt < 3; attempt++) {
      await autosave.flush();
      if (state !== 'saving') break;
    }
    return state === 'saved' ? refused || null : why();
  }

  /** Leaving now would lose what was typed: not on the server, nor here. */
  const unsafe = () => !leaving && state !== 'saved' && !onDevice;
  function whyStay() {
    if (state === 'saving') {
      return 'Still saving, and this phone could not keep a copy. Wait a moment.';
    }
    if (state === 'conflict') {
      return kind === 'page'
        ? 'What you typed is not kept on this phone. Copy my text first.'
        : 'What you typed is not kept on this phone. Keep mine as a copy first.';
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

  let older = false;
  /** How old the copy on offer is, and what restoring it would replace. */
  function describeCopy() {
    const from = autosave.recoveredFrom();
    if (!from) return;
    const when = from.at ? ` from ${stamp(from.at)}` : '';
    // By the saved draft it was typed over, not by clocks: another device may
    // have saved before this was typed on a phone that had not seen it.
    // Either may be the newer: it is often this copy, typed while a save was on
    // its way.
    const apart = from.base !== autosave.etag();
    find('[data-recovered-text]').textContent =
      (older
        ? `There is also an older unsaved copy on this phone${when}.`
        : `There is unsaved text on this phone${when}.`) +
      (apart
        ? ' The draft here was saved separately from this text, so check which one you want. Restoring it replaces the draft in the editor.'
        : ' Restoring it replaces what is in the editor.');
    if (apart) {
      restore.dataset.confirm = `Replace the draft in the editor with the text${when}? The draft was saved separately from that text, so check which one you want. The draft cannot be brought back.`;
      restore.dataset.confirmAction = 'Replace it';
    } else {
      delete restore.dataset.confirm;
    }
    if (keepRecovered) {
      keepRecovered.hidden = !apart;
      keepRecovered.textContent =
        kind === 'page' ? 'Copy that text' : 'Keep it as a new draft';
    }
  }
  function offer() {
    let copy = autosave.recovered();
    // Saved after all, and only the answer was lost.
    while (copy && written(copy) === written(current())) {
      autosave.discardRecovered();
      copy = autosave.recovered();
    }
    banner.hidden = !copy;
    describeCopy();
  }
  /** Done with the copy on offer; the next is an older one. */
  function nextCopy() {
    older = true;
    offer();
  }
  restore.addEventListener('click', () => {
    const copy = autosave.recovered();
    if (!copy || held()) return;
    fields.write(copy);
    cover.draw();
    editor.commands.setContent(copy.doc, { emitUpdate: false });
    last = JSON.stringify(current());
    drawStatus(copy);
    autosave.change(copy);
    autosave.discardRecovered();
    tell('');
    nextCopy();
  });
  find('[data-discard-recovered]').addEventListener('click', () => {
    autosave.discardRecovered();
    tell('');
    nextCopy();
  });

  /** As text alone, for where there is no other way to keep it. */
  async function copyText(
    button: HTMLButtonElement,
    { title, doc }: PostContent,
    otherwise: string
  ) {
    try {
      await navigator.clipboard.writeText(
        [title, ...docLines(doc)].filter(Boolean).join('\n\n')
      );
      button.textContent = 'Copied';
    } catch {
      tell(otherwise);
    }
  }
  keepRecovered?.addEventListener('click', async () => {
    const copy = autosave.recovered();
    if (!copy) return;
    if (kind === 'page') {
      return copyText(
        keepRecovered,
        copy,
        'Could not copy it. It is still on this phone.'
      );
    }
    keepRecovered.disabled = true;
    try {
      await createDraft(copy);
    } catch (failure) {
      return tell((failure as Error).message);
    } finally {
      keepRecovered.disabled = false;
    }
    autosave.discardRecovered();
    nextCopy();
    tell('That text is now a new draft in Posts.');
  });
  offer();

  // ---- A post changed on another device ------------------------------------

  openNewer.addEventListener('click', () => {
    if (held()) return;
    leaving = true;
    reload();
  });
  keepCopy.addEventListener('click', async () => {
    if (held()) return;
    keepCopy.disabled = true;
    try {
      const copy = await createDraft(current());
      leaving = true;
      go(`${POSTS_PAGE}/${copy}`);
    } catch (failure) {
      keepCopy.disabled = false;
      tell((failure as Error).message);
    }
  });
  copyMine?.addEventListener('click', () => {
    void copyText(
      copyMine,
      current(),
      'Could not copy. Select the text in the editor and copy it.'
    );
  });

  // ---- The big card on home -------------------------------------------------

  // One choice for the whole site, not part of the post: it saves by itself.
  const bigCard = root.querySelector<HTMLInputElement>('[data-big-card]');
  bigCard?.addEventListener('change', async () => {
    const on = bigCard.checked;
    const form = new FormData();
    form.set('id', id);
    form.set('on', on ? '1' : '0');
    bigCard.disabled = true;
    let message = 'The big card was not changed. Try again.';
    let done = false;
    try {
      const response = await fetch('/api/admin/big-card', {
        method: 'POST',
        headers: { Accept: 'application/json' },
        body: form,
      });
      done = response.ok;
      if (response.status === 401) {
        message = 'Signed out. Sign in, then change the big card again.';
      }
    } catch {
      // No answer: said below.
    }
    bigCard.disabled = false;
    if (!done) bigCard.checked = !on;
    else if (!on) message = 'No longer picked as the big card.';
    else if (published) message = 'Picked as the big card on home.';
    else message = 'It will be the big card on home once you publish.';
    // Not `tell`: that is at the top, a long way from the switch.
    showToast({ message });
  });

  // ---- Publishing ----------------------------------------------------------

  const confirmed = find<HTMLButtonElement>('[data-publish-confirmed]');
  // A photo, video, Product or event picked while the publish is on its way
  // would be left behind.
  const whileSending = [
    publish,
    ...root.querySelectorAll<HTMLButtonElement | HTMLInputElement>(
      '[data-command="photo"], [data-command="product"], ' +
        '[data-command="event"], [data-photo-file], ' +
        '[data-command="video"], [data-video-menu] button, ' +
        '[data-video-file], ' +
        '[data-cover-pick], [data-cover-file]'
    ),
  ];
  const lock = (on: boolean) => {
    for (const control of whileSending) control.disabled = on;
    events.lock(on);
    sending = on;
    arm();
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
    // Publish can be pressed from far down the post.
    problems.scrollIntoView?.({ block: 'nearest' });
  }

  publish.addEventListener('click', async () => {
    tell('');
    problems.hidden = true;
    if (held(`${notPublished()} `)) return;
    // The recovered text may be newer than the draft that would go live.
    if (!banner.hidden) {
      return tell(
        `${notPublished()} Restore or discard the unsaved text first.`
      );
    }
    sending = true;
    arm();
    const notReady = await settle();
    sending = false;
    arm();
    if (notReady) return tell(`${notPublished()} ${notReady}`);
    // One may have been picked while that saved.
    if (held(`${notPublished()} `)) return;

    const { blocking, warnings } = publishProblems(current(), {
      bigCard:
        data.published || kind !== 'post'
          ? undefined
          : bigCard?.checked
            ? 'picked'
            : noPick
              ? 'newest'
              : undefined,
    });
    if (blocking.length) {
      if (unsure) tell(MAY_BE_LIVE);
      return list(blocking);
    }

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
    if (held(`${notPublished()} `)) return;
    lock(true);
    publish.textContent = 'Publishing…';
    const stay = () => {
      lock(false);
      publish.textContent = label;
      void autosave.resume();
    };
    // Nothing may be on its way: the etag is that of what is published.
    const notReady = await settle();
    if (notReady) {
      stay();
      return tell(`${notPublished()} ${notReady}`);
    }
    // A save from here on would move the etag, and the publish be refused.
    autosave.pause();
    meant = current();
    const form = new FormData();
    form.set('id', id);
    form.set('etag', autosave.etag());
    // So that asked again, the server can tell whether this is what is live.
    form.set('content', JSON.stringify(meant));

    let answer = await askToPublish(form);
    // No answer does not mean not published.
    if (!answer) {
      unsure = true;
      await pause(ASK_AGAIN_MS);
      answer = await askToPublish(form);
    }
    if (!answer) {
      stay();
      return tell(
        'No answer, so it may or may not be published. Press Publish again to check.'
      );
    }
    const { response, body } = answer;
    if (response.ok && body?.ok) {
      // What was typed while it was on its way is saved before leaving.
      await Promise.race([autosave.resume(), pause(LEAVE_MS)]);
      const behind = body.indexed === false ? '&unlisted=1' : '';
      return go(`${POSTS_PAGE}/${id}?published=1${behind}`);
    }
    stay();
    if (response.status === 409) {
      show('conflict');
      // It was saved before asking, but the writer may have typed since.
      explainConflict(state === 'saved' ? 'saved' : onDevice ? 'kept' : 'lost');
      conflict.scrollIntoView?.({ block: 'nearest' });
      return;
    }
    if (response.status === 401) show('signed-out');
    else if (body?.problems?.length) list(body.problems);
    else {
      const why =
        body?.message ??
        (unsure ? 'Try again.' : 'That could not be published. Try again.');
      return tell(unsure ? `${MAY_BE_LIVE} ${why}` : why);
    }
    if (unsure) tell(MAY_BE_LIVE);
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

  preview?.addEventListener('click', async (event) => {
    // "View on site" is an ordinary link.
    if (preview.target) return;
    event.preventDefault();
    tell('');
    if (held()) return;
    // Opened now, filled after the save: a browser only allows a new tab
    // during the tap itself. Named, so a second preview reuses it.
    const tab = openTab(`preview-${id}`);
    // The preview shows what the server has.
    const notReady = await settle();
    if (notReady || held()) {
      tab?.close();
      if (notReady) tell(notReady);
      return;
    }
    const href = draftPreview;
    if (!tab) return go(href);
    tab.location.replace(href);
    tab.focus();
  });

  const back = find<HTMLAnchorElement>('a[data-back]');
  back.addEventListener('click', async (event) => {
    event.preventDefault();
    const refused = fields.commitTags();
    await Promise.race([autosave.flush(), pause(LEAVE_MS)]);
    if (unsafe()) return tell(whyStay());
    if (held()) return;
    if (refused) return tell(refused);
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
    forgetRemoved();
    editor.destroy();
  };
}
