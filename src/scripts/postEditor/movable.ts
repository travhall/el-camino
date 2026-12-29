/**
 * "Move up" and "Move down" for the blocks that are not text: on a phone there
 * is no dragging them, and cutting and pasting one is not something to expect.
 */
import type { Node } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import type { EditorView } from '@tiptap/pm/view';
import { buttonClasses } from '@/lib/admin/ui';

/** Past the block above (-1) or below (1) it. Nothing at either end. */
function move(view: EditorView, at: number, by: -1 | 1): void {
  const { doc, tr } = view.state;
  const node = doc.nodeAt(at);
  if (!node) return;
  const $at = doc.resolve(at);
  const index = $at.index();
  const other = $at.parent.maybeChild(index + by);
  if (!other) return;
  // The empty line kept at the end of a post is not something to get below.
  const last = index + by === $at.parent.childCount - 1;
  if (by > 0 && last && other.isTextblock && !other.content.size) return;

  const to = by < 0 ? at - other.nodeSize : at + other.nodeSize;
  tr.delete(at, at + node.nodeSize).insert(to, node);
  // The empty line kept after a block is left over once text is last, and
  // would be saved as a blank line.
  const end = tr.doc.lastChild!;
  const before = tr.doc.childCount > 1 && tr.doc.child(tr.doc.childCount - 2);
  if (end.type.name === 'paragraph' && !end.content.size && before) {
    if (before.type.name === 'paragraph') {
      tr.delete(tr.doc.content.size - end.nodeSize, tr.doc.content.size);
    }
  }
  // Its own step for undo.
  view.dispatch(closeHistory(tr));
  (view.nodeDOM(to) as HTMLElement | null)?.scrollIntoView?.({
    block: 'nearest',
  });
}

function controls(act: (by: -1 | 1) => void): HTMLElement {
  const bar = document.createElement('div');
  bar.className = 'post-editor-moves';
  bar.append(
    ...([-1, 1] as const).map((by) => {
      const button = document.createElement('button');
      const label = by < 0 ? 'Move up' : 'Move down';
      button.type = 'button';
      button.textContent = by < 0 ? '↑' : '↓';
      button.setAttribute('aria-label', label);
      button.title = label;
      button.className = buttonClasses({ variant: 'secondary' });
      // Taking focus would close the phone's keyboard.
      button.addEventListener('mousedown', (event) => event.preventDefault());
      button.addEventListener('click', () => act(by));
      return button;
    })
  );
  return bar;
}

/** `block` with the two buttons above whatever it draws. */
export function movable<Block extends Node>(block: Block): Block {
  return block.extend({
    addNodeView() {
      const draw = this.parent!()!;
      return (props) => {
        const view = draw(props);
        const dom = view.dom as HTMLElement;
        const bar = controls((by) => {
          const at = props.getPos();
          if (at !== undefined) move(props.editor.view, at, by);
        });
        // Put back after each redraw, which may replace all that was there: a
        // block also redraws itself when what it asked for arrives.
        const place = () => {
          if (bar.parentNode !== dom) dom.prepend(bar);
        };
        place();
        const redrawn = new MutationObserver(place);
        redrawn.observe(dom, { childList: true });

        return {
          ...view,
          dom,
          destroy: () => {
            redrawn.disconnect();
            view.destroy?.();
          },
          update: (...args) => {
            const kept = view.update?.(...args) ?? false;
            if (kept) place();
            return kept;
          },
          // The buttons' taps are their own, not a selection of the block.
          stopEvent: (event) =>
            bar.contains(event.target as globalThis.Node) ||
            (view.stopEvent?.(event) ?? false),
        };
      };
    },
  }) as Block;
}
