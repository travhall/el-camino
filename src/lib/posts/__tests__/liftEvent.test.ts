import { describe, it, expect } from 'vitest';
import { liftEvent } from '../liftEvent';
import type { Block, EventAttrs, PostDoc } from '../types';

const attrs: EventAttrs = {
  name: 'Open house',
  date: '2999-01-09',
  start: '11:00',
  end: '15:00',
  location: 'El Camino Skate Shop',
  description: 'Come in.\n\nStay a while.',
  url: '',
  registrationRequired: false,
  photo: { mediaId: 'a'.repeat(32), width: 800, height: 500 },
};
const event = (over: Partial<EventAttrs> = {}): Block => ({
  type: 'event',
  attrs: { ...attrs, ...over },
});
const doc = (...content: Block[]): PostDoc => ({ type: 'doc', content });
const says = (text: string): Block => ({
  type: 'paragraph',
  content: [{ type: 'text', text }],
});

describe('liftEvent', () => {
  // The facts go to the header; what was said and shown stays where it was.
  it('leaves the words and the photo where the event was', () => {
    const lifted = liftEvent(
      doc(says('before'), event(), says('after')),
      'Open house'
    );

    expect(lifted.event).toEqual(attrs);
    expect(lifted.doc.content).toEqual([
      says('before'),
      says('Come in.'),
      says('Stay a while.'),
      {
        type: 'photo',
        attrs: { ...attrs.photo, alt: 'Open house', caption: '' },
      },
      says('after'),
    ]);
  });

  it('names the event only when the title does not', () => {
    const lifted = liftEvent(
      doc(event({ description: '', photo: null })),
      'Come to our party'
    );

    expect(lifted.doc.content).toEqual([
      {
        type: 'heading',
        attrs: { level: 2 },
        content: [{ type: 'text', text: 'Open house' }],
      },
    ]);
  });

  it('leaves a post with no event, or with two, as written', () => {
    for (const written of [doc(says('words')), doc(event(), event())]) {
      expect(liftEvent(written, 'Open house')).toEqual({ doc: written });
    }
  });
});
