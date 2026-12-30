/**
 * The form behind "+ Event" and an event's "Change": the native
 * `<dialog data-event-form>` in PostEventForm. What is typed or picked in it is
 * not part of the post until "Save", so nothing but the writer may drop it: it
 * is kept open while its photo is on its way, and closing it with something in
 * it asks first.
 */
import { isDate, readTimes } from '@/lib/posts/eventDate';
import type { Cover, EventAttrs } from '@/lib/posts/types';
import { asHref, EVENT_LIMITS, isHref } from '@/lib/posts/validate';
import { siteConfig } from '@/lib/site-config';
import { createCover } from './cover';
import { eventKey, NEW_EVENT, type KeptEvents } from './keptEvents';
import type { Uploads } from './photos';

export interface Asked {
  /** The event being changed; null for a new one. */
  value: EventAttrs | null;
  done: (event: EventAttrs) => void;
  /**
   * Which kept words to bring back, when not those of `value`: the event they
   * were about is not in the post any more.
   */
  key?: string;
}

const TEXT = [
  'name',
  'date',
  'start',
  'end',
  'location',
  'description',
  'url',
] as const;
type Field = (typeof TEXT)[number];

const PHOTO = {
  prefix: 'event-photo',
  words: {
    add: 'Add a photo',
    replace: 'Replace photo',
    remove: 'Remove photo',
    uploading: 'Uploading the photo…',
  },
};

const STILL = 'The photo is still uploading. Wait for it, or cancel it.';
const FAILED = 'The photo did not upload. Try again or cancel it.';
const UNREADABLE = 'That photo could not be read. Cancel it, or pick another.';

const wired = new WeakMap<HTMLDialogElement, (asked: Asked) => void>();

export function editEvent(asked: Asked): void {
  const dialog = document.querySelector<HTMLDialogElement>(
    'dialog[data-event-form]'
  );
  if (dialog) wired.get(dialog)?.(asked);
}

export function createEventForm(
  root: HTMLElement,
  uploads: Uploads,
  kept: KeptEvents,
  {
    added,
    closed,
  }: {
    /** A new event is in the post. */
    added: () => void;
    /** The form has gone, saved or not. */
    closed: () => void;
  }
) {
  const dialog = root.querySelector<HTMLDialogElement>(
    'dialog[data-event-form]'
  );
  if (!dialog) {
    return {
      isOpen: () => false,
      dirty: () => false,
      uploading: () => false,
      lock: () => {},
      stop: () => {},
    };
  }
  const find = <T extends HTMLElement = HTMLButtonElement>(selector: string) =>
    dialog.querySelector<T>(selector)!;
  const sheet = find<HTMLFormElement>('[data-event-sheet]');
  const scroller = dialog.querySelector<HTMLElement>('[data-event-fields]');
  const field = (name: string) => find<HTMLInputElement>(`[name="${name}"]`);
  const registration = field('registrationRequired');
  const heading = find<HTMLElement>('[data-event-heading]');
  const cancel = find('[data-event-cancel]');
  const error = find<HTMLElement>('[data-event-error]');
  const restored = dialog.querySelector<HTMLElement>('[data-event-restored]');

  let asked: Asked;
  let picked: Cover | null = null;
  /** Where what is in the form is kept. */
  let key = NEW_EVENT;
  /** The form as it was opened. */
  let before = '';
  /** Saved or thrown away: closing is what was meant. */
  let settled = true;
  let locked = false;

  /** As typed, spaces and all. */
  const typed = (): EventAttrs => ({
    ...(Object.fromEntries(
      TEXT.map((name) => [name, field(name).value])
    ) as Record<Field, string>),
    registrationRequired: registration.checked,
    photo: picked,
  });
  const read = (): EventAttrs => {
    const event = typed();
    for (const name of TEXT) event[name] = event[name].trim();
    return event;
  };
  const times = find<HTMLElement>('[data-event-times]');
  const timesText = find<HTMLElement>('[data-event-times-text]');
  const timesFix = find('[data-event-times-fix]');
  let fix: ReturnType<typeof readTimes>['fix'] = null;
  function sayTimes() {
    const read = readTimes(field('start').value, field('end').value);
    fix = read.fix;
    times.hidden = !read.text;
    timesText.textContent = read.odd
      ? `${read.text}. Check AM and PM.`
      : read.text;
    timesText.classList.toggle('font-semibold', read.odd);
    timesText.classList.toggle('text-(--status-danger-text)', read.odd);
    timesFix.textContent = fix?.label ?? '';
    timesFix.hidden = !fix;
  }
  function fill(event: EventAttrs | null) {
    for (const name of TEXT) field(name).value = event?.[name] ?? '';
    registration.checked = event?.registrationRequired ?? false;
    picked = event?.photo ?? null;
    photo.draw();
    sayTimes();
  }
  /** The browser gives '' for a half-typed date or time, which would drop it. */
  const half = (name: Field) => Boolean(field(name).validity?.badInput);

  const changed = () =>
    photo.waiting() !== null ||
    TEXT.some(half) ||
    JSON.stringify(read()) !== before;

  function say(words: string) {
    error.textContent = words;
    error.hidden = !words;
  }

  /** "Cancel" asks first only when there is something to lose. */
  function mark() {
    say('');
    // At once, not on leaving: the page may be dropped without a word.
    if (JSON.stringify(read()) !== before) kept.set(key, typed());
    else kept.drop(key);
    if (changed()) {
      cancel.dataset.confirm = asked.value
        ? 'Throw away your changes to this event?'
        : 'Throw away this event?';
      cancel.dataset.confirmAction = 'Throw away';
    } else {
      delete cancel.dataset.confirm;
    }
  }

  const photo = createCover(
    dialog,
    uploads,
    () => picked,
    (next) => {
      picked = next;
      mark();
    },
    () => mark(),
    PHOTO
  );

  /** What keeps the event from being saved, and where. */
  function problem(event: EventAttrs): [string, Field?] | null {
    if (!event.name) return ['Add the name of the event.', 'name'];
    if (!isDate(event.date)) return ['Pick a date.', 'date'];
    const unfinished = (['start', 'end'] as const).find(half);
    if (unfinished) return ['Finish the time, or clear it.', unfinished];
    if (event.end && !event.start) {
      return ['Add a start time, or clear the end time.', 'start'];
    }
    // Not `maxlength`, which cuts off a paste without a word.
    for (const [name, limit] of Object.entries(EVENT_LIMITS)) {
      const key = name as keyof typeof EVENT_LIMITS;
      if (event[key].length > limit) {
        return [
          `The ${name} is too long. Use ${limit} characters or fewer.`,
          key,
        ];
      }
    }
    const href = event.url && asHref(event.url);
    if (href === null || (href && !isHref(href))) {
      return [
        'That sign-up link will not work. Use a web address or an email address.',
        'url',
      ];
    }
    const waiting = photo.waiting();
    return waiting ? [waiting === 'failed' ? why() : STILL] : null;
  }
  /** What to say of a photo that failed: only some can be tried again. */
  const why = () => (photo.unreadable() ? UNREADABLE : FAILED);
  const stopWatching = uploads.subscribe(() => {
    if (error.textContent === STILL && photo.waiting() === 'failed') {
      say(why());
    }
  });

  function close() {
    settled = true;
    kept.drop(key);
    photo.drop();
    dialog!.close();
    closed();
  }

  function open(next: Asked) {
    if (locked) return;
    asked = next;
    settled = false;
    const value = next.value;
    key = next.key ?? (value ? eventKey(value) : NEW_EVENT);
    fill(value);
    if (!value) field('location').value = siteConfig.name;
    before = JSON.stringify(read());
    // Over what the event says now, so that "Cancel" still asks.
    const draft = kept.get(key);
    if (draft) fill(draft);
    if (restored) {
      restored.hidden = !draft;
      restored.textContent = draft
        ? 'Brought back from before. Cancel throws it away.'
        : '';
    }
    heading.textContent = value ? 'Change event' : 'Add an event';
    mark();
    dialog!.showModal();
    fit();
    if (scroller) scroller.scrollTop = 0;
    if (!value) field('name').focus();
  }
  wired.set(dialog, open);

  sheet.addEventListener('submit', (submitted) => {
    submitted.preventDefault();
    const event = read();
    const wrong = problem(event);
    if (wrong) {
      const [words, at] = wrong;
      say(words);
      if (at) field(at).focus();
      return;
    }
    if (event.url) event.url = asHref(event.url)!;
    close();
    asked.done(event);
    if (!asked.value) added();
  });
  for (const type of ['input', 'change']) {
    sheet.addEventListener(type, sayTimes);
  }
  timesFix.addEventListener('click', () => {
    if (!fix) return;
    const changedField = field(fix.field);
    changedField.value = fix.time;
    // As if typed, so that it is kept and "Cancel" knows.
    changedField.dispatchEvent(new Event('input', { bubbles: true }));
  });
  sheet.addEventListener('input', mark);
  sheet.addEventListener('change', mark);
  // adminConfirm has asked by the time this runs.
  cancel.addEventListener('click', close);
  // Escape, or a phone's back button.
  dialog.addEventListener('cancel', (event) => {
    // The photo input's too, when its picker is dismissed: it bubbles.
    if (event.target !== dialog) return;
    event.preventDefault();
    cancel.click();
  });
  // A browser may close it all the same, the second time it is asked.
  dialog.addEventListener('close', () => {
    if (settled || dialog.open) return;
    if (changed()) dialog.showModal();
    else close();
  });

  // A phone's keyboard covers the page without resizing it: the form is held
  // to what can be seen, so that all of it can be scrolled to.
  const view = window.visualViewport;
  function fit() {
    if (view) sheet.style.maxHeight = `${view.height - 16}px`;
  }
  view?.addEventListener('resize', fit);

  return {
    /** True while the form is open: what is in it is not in the post yet. */
    isOpen: () => dialog.open,
    dirty: () => dialog.open && changed(),
    uploading: () => photo.waiting() !== null,
    /** While publishing: anything saved now would be left behind. */
    lock(on: boolean) {
      locked = on;
    },
    stop() {
      photo.stop();
      stopWatching();
      view?.removeEventListener('resize', fit);
    },
  };
}
