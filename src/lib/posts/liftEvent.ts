/** A post about one event says when and where in its header. */
import type { Block, EventAttrs, PostDoc } from './types';

interface Lifted {
  /** The post with its event turned into the words and photo it held. */
  doc: PostDoc;
  /** The one event, for the header. Not set with none, or several. */
  event?: EventAttrs;
}

const words = (text: string) => [{ type: 'text' as const, text }];

function without(event: EventAttrs, title: string): Block[] {
  const { name, description, photo } = event;
  const named: Block[] =
    name.trim().toLowerCase() === title.trim().toLowerCase()
      ? []
      : [{ type: 'heading', attrs: { level: 2 }, content: words(name) }];
  const said: Block[] = description
    .split('\n')
    .filter((line) => line.trim())
    .map((line) => ({ type: 'paragraph', content: words(line.trim()) }));
  const shown: Block[] = photo
    ? [{ type: 'photo', attrs: { ...photo, alt: name, caption: '' } }]
    : [];
  return [...named, ...said, ...shown];
}

export function liftEvent(doc: PostDoc, title: string): Lifted {
  const events = doc.content.filter((block) => block.type === 'event');
  if (events.length !== 1) return { doc };
  const [only] = events;
  return {
    event: only.attrs,
    doc: {
      type: 'doc',
      content: doc.content.flatMap((block) =>
        block === only ? without(only.attrs, title) : [block]
      ),
    },
  };
}
