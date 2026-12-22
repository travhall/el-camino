/** An event in the editor: a card of what it says, with Change and Remove. */
import { closeHistory } from '@tiptap/pm/history';
import type { EditorView } from '@tiptap/pm/view';
import { buttonClasses, type ButtonVariant } from '@/lib/admin/ui';
import {
  formatEventDate,
  formatEventTime,
  hasPassed,
} from '@/lib/posts/eventDate';
import { mediaPath } from '@/lib/posts/mediaPath';
import type { EventAttrs } from '@/lib/posts/types';
import { box, insertBlocks, named } from './box';
import { editEvent } from './eventForm';

const insert = (view: EditorView, attrs: EventAttrs) =>
  insertBlocks(view, [view.state.schema.nodes.event.create(attrs)]);

/** "+ Event" */
export function addEvent(view: EditorView): void {
  editEvent({ value: null, done: (attrs) => insert(view, attrs) });
}

const make = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '') =>
  Object.assign(document.createElement(tag), { textContent: text });

function button(
  text: string,
  label: string,
  variant: ButtonVariant,
  act?: () => void
) {
  const made = make('button', text);
  made.type = 'button';
  made.setAttribute('aria-label', label);
  made.className = buttonClasses({ variant });
  // Taking focus would close the phone's keyboard.
  made.addEventListener('mousedown', (event) => event.preventDefault());
  if (act) made.addEventListener('click', act);
  return made;
}

export const event = box(
  'event',
  {
    name: null,
    date: null,
    start: '',
    end: '',
    location: '',
    description: '',
    url: '',
    registrationRequired: false,
    photo: null,
  },
  // Only for copying: the card below is what the writer sees.
  ({ name }) => named('Event', name)
).extend({
  addNodeView() {
    return ({ node: first, editor, getPos }) => {
      let node = first;
      const dom = make('div');
      dom.className = 'post-editor-block';
      dom.dataset.event = '';

      function change() {
        editEvent({
          value: node.attrs as EventAttrs,
          done: (attrs) => {
            const at = getPos();
            // Gone meanwhile: what was typed still goes in.
            if (at === undefined) return insert(editor.view, attrs);
            const tr = editor.state.tr.setNodeMarkup(at, undefined, attrs);
            // Its own step for undo.
            editor.view.dispatch(closeHistory(tr));
          },
        });
      }

      function draw() {
        const attrs = node.attrs as EventAttrs;
        const remove = button('Remove', 'Remove event', 'quiet-danger', () => {
          const at = getPos()!;
          const tr = editor.state.tr.delete(at, at + node.nodeSize);
          editor.view.dispatch(closeHistory(tr));
        });
        // More is typed into one of these than into any other block.
        remove.dataset.confirm = 'Remove this event?';
        remove.dataset.confirmAction = 'Remove';
        const actions = make('div');
        actions.append(
          button('Change', `Change ${attrs.name}`, 'secondary', change),
          remove
        );

        const lines = [
          [formatEventDate(attrs.date), formatEventTime(attrs.start, attrs.end)]
            .filter(Boolean)
            .join(' · '),
          attrs.location,
          attrs.url && `Sign-up link: ${attrs.url}`,
          attrs.registrationRequired ? 'Registration required' : '',
          hasPassed(attrs.date) ? 'This event has passed' : '',
        ];
        dom.replaceChildren(
          make('strong', attrs.name),
          ...lines.filter(Boolean).map((line) => make('span', line)),
          actions
        );
        if (attrs.photo) {
          const picture = make('img');
          picture.src = mediaPath(attrs.photo.mediaId);
          picture.alt = '';
          dom.prepend(picture);
        }
      }
      draw();

      return {
        dom,
        update(next) {
          if (next.type !== node.type) return false;
          node = next;
          draw();
          return true;
        },
        // The buttons' taps are their own, not a selection of the card.
        stopEvent: (tapped) =>
          (tapped.target as Element).closest?.('button') != null,
        ignoreMutation: () => true,
      };
    };
  },
});
