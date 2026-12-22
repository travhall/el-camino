/**
 * Picked Products in the editor: their names, and any the shop no longer has
 * flagged, with a way to find it again.
 */
import { closeHistory } from '@tiptap/pm/history';
import type { EditorView } from '@tiptap/pm/view';
import { buttonClasses } from '@/lib/admin/ui';
import { box, insertBlocks, named } from './box';
import { MAX_PICKS, pickProducts, type Picked } from './productPicker';

/** "+ Product": one block holding what was ticked. */
export function addProducts(view: EditorView): void {
  pickProducts({
    done: (items) =>
      insertBlocks(view, [view.state.schema.nodes.products.create({ items })]),
  });
}

export const products = (missing: ReadonlySet<string>) =>
  box('products', { items: [] }, ({ items }) =>
    named('Products', items.map((item) => item.name).join(', '))
  ).extend({
    addNodeView() {
      return ({ node, editor, getPos }) => {
        let items = node.attrs.items as Picked[];
        const dom = document.createElement('div');
        dom.className = 'post-editor-block';
        dom.dataset.products = '';

        function change(next: Picked[]) {
          const at = getPos();
          if (at === undefined) return;
          const { tr } = editor.state;
          if (next.length) tr.setNodeMarkup(at, undefined, { items: next });
          else tr.delete(at, at + 1);
          // Its own step for undo.
          editor.view.dispatch(closeHistory(tr));
        }

        function replace(gone: Picked) {
          pickProducts({
            query: gone.name,
            limit: MAX_PICKS - items.length + 1,
            done: (chosen) => {
              const others = new Set(items.map((item) => item.id));
              change(
                items.flatMap((item) =>
                  item.id === gone.id
                    ? chosen.filter((one) => !others.has(one.id))
                    : [item]
                )
              );
            },
          });
        }

        function button(text: string, label: string, act: () => void) {
          const element = document.createElement('button');
          element.type = 'button';
          element.textContent = text;
          element.setAttribute('aria-label', label);
          element.className = buttonClasses({ variant: 'secondary' });
          // Taking focus would close the phone's keyboard.
          element.addEventListener('mousedown', (event) =>
            event.preventDefault()
          );
          element.addEventListener('click', act);
          return element;
        }

        function draw() {
          const list = document.createElement('ul');
          list.append(
            ...items.map((item) => {
              const row = document.createElement('li');
              const name = document.createElement('span');
              name.textContent = item.name;
              row.append(name);
              if (missing.has(item.id)) {
                row.dataset.missing = '';
                name.textContent = `⚠ ${item.name}: not in the shop any more`;
                row.append(
                  button(
                    'Find it again',
                    `${item.name} is not in the shop any more. Find it again`,
                    () => replace(item)
                  )
                );
              }
              row.append(
                button('Remove', `Remove ${item.name}`, () =>
                  change(items.filter((one) => one.id !== item.id))
                )
              );
              return row;
            })
          );
          const title = document.createElement('strong');
          title.textContent = items.length > 1 ? 'Products' : 'Product';
          dom.replaceChildren(title, list);
        }
        draw();

        return {
          dom,
          update: (next) => {
            if (next.type !== node.type) return false;
            items = next.attrs.items as Picked[];
            draw();
            return true;
          },
          // The buttons' taps are their own, not a selection of the block.
          stopEvent: (event) =>
            (event.target as Element).closest?.('button') != null,
          ignoreMutation: () => true,
        };
      };
    },
  });
