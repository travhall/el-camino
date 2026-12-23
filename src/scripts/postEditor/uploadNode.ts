/**
 * A file from the phone in the editor: a photo or a clip. Until it has arrived
 * it shows how it is getting on. A block without its id is never saved (see
 * toDoc), so `upload` names it for as long as the page is open.
 */
import type { Editor, NodeViewRendererProps } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import type { Node as PMNode } from '@tiptap/pm/model';
import { buttonClasses, type ButtonVariant } from '@/lib/admin/ui';
import { insertBlocks } from './box';
import type { Upload, Waiting } from './photos';

/** Which block, and the setting that says its file has arrived. */
const ID = { photo: 'mediaId', video: 'publicId' } as const;
type Kind = keyof typeof ID;

/** What these need of an upload queue. */
interface Queue {
  get: (id: string) => Upload<object> | undefined;
  retry: (id: string) => void;
  cancel: (id: string) => void;
  subscribe: (listener: () => void) => () => void;
}

export const make = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  text = ''
) => Object.assign(document.createElement(tag), { textContent: text });

export function button(
  text: string,
  run: () => void,
  variant: ButtonVariant = 'secondary'
) {
  const made = make('button', text);
  made.type = 'button';
  made.className = buttonClasses({ variant });
  // Taking focus would close the phone's keyboard.
  made.addEventListener('mousedown', (event) => event.preventDefault());
  made.addEventListener('click', run);
  return made;
}

export function insertUploads(
  editor: Editor,
  type: Kind,
  uploads: string[]
): void {
  const node = editor.state.schema.nodes[type];
  insertBlocks(
    editor.view,
    uploads.map((upload) => node.create({ upload }))
  );
}

/** Puts each file that has arrived in its place. */
export function fillUploads(editor: Editor, type: Kind, uploads: Queue): void {
  const tr = editor.state.tr;
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name !== type || !node.attrs.upload) return;
    const result = uploads.get(node.attrs.upload)?.result;
    if (!result) return;
    for (const [name, value] of Object.entries({ ...result, upload: null })) {
      tr.setNodeAttribute(pos, name, value);
    }
  });
  // Not a step to undo: undoing would leave a placeholder behind.
  if (tr.docChanged) editor.view.dispatch(tr.setMeta('addToHistory', false));
}

/** The files in the text that have not arrived. */
export function countWaiting(
  editor: Editor,
  type: Kind,
  uploads: Queue
): Waiting {
  const waiting = { busy: 0, failed: 0 };
  editor.state.doc.descendants((node) => {
    if (node.type.name !== type || node.attrs[ID[type]]) return;
    const state = uploads.get(node.attrs.upload)?.state ?? 'failed';
    waiting[state === 'failed' ? 'failed' : 'busy']++;
  });
  return waiting;
}

/** Reads back a block cut and pasted while its file was still on its way. */
export const onItsWayRule = (type: Kind, uploads: Queue) => ({
  tag: `div[data-post-block="${type}"]`,
  getAttrs: (element: HTMLElement) => {
    try {
      const attrs = JSON.parse(element.dataset.attrs ?? '');
      return uploads.get(attrs.upload) ? attrs : false;
    } catch {
      return false;
    }
  },
});

export function uploadView(
  type: Kind,
  uploads: Queue,
  {
    arrived,
    refresh,
    busy,
    showPercent = false,
  }: {
    /** What is shown once it is here, above "Remove". */
    arrived: (node: () => PMNode, pos: () => number) => HTMLElement[];
    /** Keeps that in step with the node. */
    refresh?: (dom: HTMLElement, node: PMNode) => void;
    /** What is said while it is on its way. */
    busy: (upload: Upload<object>) => string;
    showPercent?: boolean;
  }
) {
  const idAttr = ID[type];
  return ({ node: first, editor, getPos }: NodeViewRendererProps) => {
    let node = first;
    let drawn = '';
    const dom = make('div');
    dom.className = 'post-editor-block';
    dom.dataset[type] = '';

    function remove() {
      const made = button(
        'Remove',
        () => {
          const { upload } = node.attrs;
          const from = getPos()!;
          const tr = editor.state.tr.delete(from, from + node.nodeSize);
          editor.view.dispatch(closeHistory(tr));
          // Only here: a cut block may be pasted back.
          uploads.cancel(upload);
        },
        'quiet-danger'
      );
      made.setAttribute('aria-label', `Remove ${type}`);
      return made;
    }

    function failed() {
      const error = uploads.get(node.attrs.upload)?.error;
      const why = make(
        'p',
        error?.message ?? `This ${type} is not here any more. Remove it.`
      );
      why.setAttribute('role', 'alert');
      const actions = make('div');
      if (error?.reason === 'signed-out') {
        const signIn = make('a', 'Sign in');
        signIn.href = '/admin/login?from=/admin';
        signIn.target = '_blank';
        signIn.rel = 'noopener';
        signIn.className = buttonClasses();
        actions.append(signIn);
      }
      // The same file would fare no better the second time.
      if (error && !['unreadable', 'refused'].includes(error.reason)) {
        actions.append(
          button('Try again', () => uploads.retry(node.attrs.upload))
        );
      }
      actions.append(remove());
      dom.replaceChildren(why, actions);
    }

    function onItsWay() {
      const words = make('p');
      words.setAttribute('role', 'status');
      const progress = make('progress');
      progress.max = 1;
      progress.setAttribute('aria-label', `Uploading ${type}`);
      // Not in the status line, which would be read out at every step.
      const percent = showPercent ? [make('span')] : [];
      dom.replaceChildren(words, progress, ...percent, remove());
    }

    function draw() {
      const { [idAttr]: id, upload } = node.attrs;
      const found = uploads.get(upload);
      const phase = id
        ? 'arrived'
        : !found || found.state === 'failed'
          ? 'failed'
          : 'onItsWay';
      // Built once for each, so that a field being typed in stays put. The
      // same view may be handed another file.
      const key = phase === 'arrived' ? id : phase;
      if (key !== drawn) {
        drawn = key;
        if (phase === 'arrived') {
          dom.replaceChildren(
            ...arrived(
              () => node,
              () => getPos()!
            ),
            remove()
          );
        } else if (phase === 'failed') failed();
        else onItsWay();
      }
      if (phase === 'arrived') {
        refresh?.(dom, node);
      } else if (phase === 'onItsWay') {
        const words = dom.querySelector('p')!;
        const said = busy(found!);
        if (words.textContent !== said) words.textContent = said;
        dom.querySelector('progress')!.value = found!.progress;
        const percent = dom.querySelector(':scope > span');
        if (percent) {
          percent.textContent = `${Math.round(found!.progress * 100)}%`;
        }
      }
    }
    const stop = uploads.subscribe(draw);
    draw();

    return {
      dom,
      update(next: PMNode) {
        if (next.type !== node.type) return false;
        node = next;
        draw();
        return true;
      },
      // What is typed or tapped in here is not the editor's to handle.
      stopEvent: (event: Event) =>
        Boolean((event.target as HTMLElement).closest?.('input, button, a')),
      ignoreMutation: () => true,
      destroy: stop,
    };
  };
}
