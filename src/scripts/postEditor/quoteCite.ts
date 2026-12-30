/**
 * Who said a quote: a field of its own under the words, saved on the quote as
 * `cite`. The quote is Tiptap's own otherwise, shortcuts and toolbar command
 * included.
 */
import { Blockquote } from '@tiptap/extension-blockquote';
import type { Node as ProseNode } from '@tiptap/pm/model';
import type { EditorView } from '@tiptap/pm/view';
import { CITE_MAX } from '@/lib/posts/validate';

function quoteView(
  node: ProseNode,
  view: EditorView,
  getPos: () => number | undefined
) {
  const dom = document.createElement('blockquote');
  const words = dom.appendChild(document.createElement('div'));
  const cite = dom.appendChild(document.createElement('cite'));
  cite.contentEditable = 'false';
  const input = cite.appendChild(document.createElement('input'));
  input.type = 'text';
  input.maxLength = CITE_MAX;
  input.placeholder = 'Who said it (optional)';
  input.setAttribute('aria-label', 'Who said it');
  input.value = node.attrs.cite ?? '';

  input.addEventListener('input', () => {
    const at = getPos();
    if (at === undefined) return;
    view.dispatch(
      view.state.tr.setNodeAttribute(at, 'cite', input.value || null)
    );
  });
  // Done with the name: back to the text.
  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    view.focus();
  });

  return {
    dom,
    contentDOM: words,
    update(next: ProseNode) {
      if (next.type !== node.type) return false;
      const value = next.attrs.cite ?? '';
      // Undo changes it from outside; typing already matches.
      if (input.value !== value) input.value = value;
      return true;
    },
    // Keys and taps in the field are its own, not the editor's.
    stopEvent: (event: Event) => cite.contains(event.target as Node),
    ignoreMutation: (mutation: { target: Node }) =>
      cite.contains(mutation.target),
  };
}

export const quote = Blockquote.extend({
  addAttributes() {
    return {
      cite: {
        default: null,
        // So that copying a quote takes its name along.
        parseHTML: (el) => el.getAttribute('data-cite'),
        renderHTML: ({ cite }) => (cite ? { 'data-cite': cite } : {}),
      },
    };
  },
  addNodeView() {
    return ({ node, editor, getPos }) => quoteView(node, editor.view, getPos);
  },
});
