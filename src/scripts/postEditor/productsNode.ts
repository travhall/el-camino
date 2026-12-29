/**
 * Picked Products in the editor, a line each: photo, name, price
 * and stock, and any the shop no longer has flagged, with a way to find it
 * again. Only id and name are kept in the post; the rest is asked for.
 */
import { closeHistory } from '@tiptap/pm/history';
import type { EditorView } from '@tiptap/pm/view';
import { buttonClasses } from '@/lib/admin/ui';
import { toNetlifyImageCDN } from '@/lib/image/netlifyImageCDN';
import type { ProductHit } from '@/lib/posts/productSearch';
import type { ProductStyle } from '@/lib/posts/types';
import { MoneyUtils } from '@/lib/square/money';
import { box, insertBlocks, named } from './box';
import { MAX_PICKS, pickProducts, type Picked } from './productPicker';

const LAYOUTS: [string, ProductStyle | null][] = [
  ['Grid', null],
  ['Swipe row', 'swipe'],
  ['List', 'list'],
];

type CardInfo = ProductHit & { stock: number | null };

/** Nothing if it cannot be had: the cards then show their names alone. */
async function cardInfo(ids: string[]): Promise<CardInfo[]> {
  try {
    const response = await fetch(
      `/api/admin/product-search?ids=${ids.map(encodeURIComponent).join(',')}`,
      { headers: { Accept: 'application/json' } }
    );
    const body = await response.json();
    return response.ok && body.ok ? body.products : [];
  } catch {
    return [];
  }
}

/** "+ Product": one block holding what was ticked. */
export function addProducts(view: EditorView): void {
  pickProducts({
    done: (items) =>
      insertBlocks(view, [view.state.schema.nodes.products.create({ items })]),
  });
}

export const products = (missing: ReadonlySet<string>) =>
  box('products', { items: [], style: null }, ({ items }) =>
    named('Products', items.map((item) => item.name).join(', '))
  ).extend({
    addNodeView() {
      return ({ node, editor, getPos }) => {
        let items = node.attrs.items as Picked[];
        let style = node.attrs.style as ProductStyle | null;
        const dom = document.createElement('div');
        dom.className = 'post-editor-block';
        dom.dataset.products = '';

        function change(next: Picked[], layout = style) {
          const at = getPos();
          if (at === undefined) return;
          const { tr } = editor.state;
          if (next.length) {
            tr.setNodeMarkup(at, undefined, { items: next, style: layout });
          } else tr.delete(at, at + 1);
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

        function edit() {
          pickProducts({
            chosen: items,
            done: (chosen) => change(chosen),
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

        function layouts() {
          const group = document.createElement('div');
          group.className = 'post-editor-layouts';
          group.setAttribute('role', 'group');
          group.setAttribute('aria-label', 'Layout');
          group.append(
            ...LAYOUTS.map(([text, value]) => {
              const choice = button(text, `${text} layout`, () =>
                change(items, value)
              );
              const chosen = value === (style ?? null);
              choice.className = buttonClasses({
                variant: chosen ? 'primary' : 'secondary',
              });
              choice.setAttribute('aria-pressed', String(chosen));
              return choice;
            })
          );
          return group;
        }

        /** What a card shows beyond the name, once it has been had. */
        const info = new Map<string, CardInfo>();
        const asked = new Set<string>();

        function fetchInfo() {
          const ids = items
            .map(({ id }) => id)
            .filter((id) => !missing.has(id) && !asked.has(id));
          if (!ids.length) return;
          for (const id of ids) asked.add(id);
          void cardInfo(ids).then((found) => {
            if (!found.length) return;
            for (const one of found) info.set(one.id, one);
            draw();
          });
        }

        const make = (tag: string, className: string, text = '') =>
          Object.assign(document.createElement(tag), {
            className,
            textContent: text,
          });

        function card(item: Picked) {
          const row = document.createElement('li');
          const known = info.get(item.id);
          if (known) {
            const picture = document.createElement('img');
            picture.src = toNetlifyImageCDN(known.image, 320);
            picture.alt = '';
            picture.loading = 'lazy';
            row.append(picture);
          }
          const name = make('span', 'post-editor-card-name', item.name);
          row.append(name);
          if (known) {
            const facts = make('span', 'post-editor-card-facts');
            const price = MoneyUtils.format(MoneyUtils.fromFloat(known.price));
            facts.append(make('strong', '', price));
            if (known.stock === 0) facts.append(make('em', '', 'Out of Stock'));
            else if (known.stock !== null) {
              facts.append(make('span', '', `${known.stock} in stock`));
            }
            row.append(facts);
          }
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
          const remove = button('×', `Remove ${item.name}`, () =>
            change(items.filter((one) => one.id !== item.id))
          );
          remove.classList.add('post-editor-card-remove');
          row.append(remove);
          return row;
        }

        function draw() {
          const list = document.createElement('ul');
          // The post's layout. Here every Product gets a line.
          list.dataset.layout = style ?? 'grid';
          list.append(...items.map(card));
          const title = document.createElement('strong');
          title.textContent = items.length > 1 ? 'Products' : 'Product';
          const more = button('Edit Products', 'Edit Products', edit);
          more.classList.add('post-editor-edit');
          const tools = make('div', 'post-editor-tools');
          tools.append(layouts(), more);
          // The move arrows are put ahead of this and share the row.
          dom.replaceChildren(tools, title, list);
          fetchInfo();
        }
        draw();

        return {
          dom,
          update: (next) => {
            if (next.type !== node.type) return false;
            items = next.attrs.items as Picked[];
            style = next.attrs.style as ProductStyle | null;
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
