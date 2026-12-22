/**
 * What is typed in the event form and not yet in the post, kept on the device:
 * iOS can drop the page without asking, while the camera is open for one.
 *
 * `post-event:<id>` holds `{ [which]: values }`, newest last, where `which` is
 * a new event or the one being changed, as it was.
 */
import type { EventAttrs } from '@/lib/posts/types';

export const NEW_EVENT = 'new';

/** Events have no ids: what one says is what tells it from another. */
export const eventKey = (event: EventAttrs): string =>
  JSON.stringify([
    event.name,
    event.date,
    event.start,
    event.end,
    event.location,
    event.description,
    event.url,
    event.registrationRequired,
    event.photo?.mediaId ?? null,
  ]);

const TEXT = [
  'name',
  'date',
  'start',
  'end',
  'location',
  'description',
  'url',
] as const;

const usable = (values: EventAttrs) =>
  TEXT.every((name) => typeof values?.[name] === 'string');

export function createKeptEvents(
  id: string,
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
) {
  const key = `post-event:${id}`;

  /** Nothing, for storage that throws or holds something else. */
  function all(): Record<string, EventAttrs> {
    try {
      const found: unknown = JSON.parse(storage.getItem(key) ?? '{}');
      return Object.fromEntries(
        Object.entries(found as Record<string, EventAttrs>).filter(
          ([, values]) => usable(values)
        )
      );
    } catch {
      return {};
    }
  }

  function write(kept: Record<string, EventAttrs>) {
    try {
      if (Object.keys(kept).length) {
        storage.setItem(key, JSON.stringify(kept));
      } else {
        storage.removeItem(key);
      }
    } catch {
      // Full or blocked: the form works, and the browser asks before leaving.
    }
  }

  return {
    get: (which: string): EventAttrs | undefined => all()[which],
    /** The one typed in last. */
    newest: (): [string, EventAttrs] | undefined =>
      Object.entries(all()).at(-1),
    set(which: string, values: EventAttrs): void {
      const kept = all();
      delete kept[which];
      write({ ...kept, [which]: values });
    },
    drop(which: string): void {
      const kept = all();
      if (!(which in kept)) return;
      delete kept[which];
      write(kept);
    },
  };
}

export type KeptEvents = ReturnType<typeof createKeptEvents>;
