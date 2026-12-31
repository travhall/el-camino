/**
 * The formatting bar: buttons with `data-command`, kept above the phone
 * keyboard.
 */
import type { Editor } from '@tiptap/core';
import { parseEmbedUrl } from '@/lib/posts/embeds';
import { asHref } from '@/lib/posts/validate';
import { insertEmbed } from './embed';
import { addEvent } from './eventNode';
import { askForLink } from './linkDialog';
import { addProducts } from './productsNode';

interface Command {
  run: (editor: Editor, bar: HTMLElement) => void;
  /** For a button that shows whether it is on. */
  active?: (editor: Editor) => boolean;
}

const heading = (level: 2 | 3): Command => ({
  run: (editor) => editor.chain().focus().toggleHeading({ level }).run(),
  active: (editor) => editor.isActive('heading', { level }),
});

async function link(editor: Editor) {
  const current = editor.getAttributes('link').href as string | undefined;
  const typed = await askForLink({
    title: current ? 'Edit link' : 'Add a link',
    confirm: current ? 'Save' : 'Add link',
    value: current,
    removable: Boolean(current),
    refuse: (text) =>
      asHref(text)
        ? null
        : 'That link will not work. Use a web address or an email address.',
  });
  if (typed === null) return;

  const chain = editor.chain().focus().extendMarkRange('link');
  if (!typed) return void chain.unsetLink().run();
  const href = asHref(typed)!;
  // With nothing selected there is nothing to turn into a link, so write it.
  if (editor.state.selection.empty && !current) {
    chain
      .insertContent({
        type: 'text',
        text: typed,
        marks: [{ type: 'link', attrs: { href } }],
      })
      .run();
  } else {
    chain.setLink({ href }).run();
  }
}

async function videoLink(editor: Editor) {
  const typed = await askForLink({
    title: 'Add a video',
    confirm: 'Add video',
    refuse: (text) =>
      parseEmbedUrl(text)
        ? null
        : "That link can't be embedded. YouTube, Vimeo, Instagram and TikTok work.",
  });
  if (typed) insertEmbed(editor.view, parseEmbedUrl(typed)!);
}

/** The choices under "+ Video". */
function showVideoMenu(bar: HTMLElement, open: boolean) {
  const menu = bar.querySelector<HTMLElement>('[data-video-menu]');
  if (!menu) return;
  menu.hidden = !open;
  bar
    .querySelector('[data-command="video"]')
    ?.setAttribute('aria-expanded', String(open));
}

/** On a phone, "Add" opens what does not fit on the bar's one row. */
function showMore(bar: HTMLElement, open: boolean) {
  bar.toggleAttribute('data-more-open', open);
  bar
    .querySelector('[data-command="more"]')
    ?.setAttribute('aria-expanded', String(open));
}

const COMMANDS: Record<string, Command> = {
  more: {
    run: (_, bar) => showMore(bar, !bar.hasAttribute('data-more-open')),
  },
  bold: {
    run: (editor) => editor.chain().focus().toggleBold().run(),
    active: (editor) => editor.isActive('bold'),
  },
  italic: {
    run: (editor) => editor.chain().focus().toggleItalic().run(),
    active: (editor) => editor.isActive('italic'),
  },
  heading: heading(2),
  subheading: heading(3),
  bulletList: {
    run: (editor) => editor.chain().focus().toggleBulletList().run(),
    active: (editor) => editor.isActive('bulletList'),
  },
  orderedList: {
    run: (editor) => editor.chain().focus().toggleOrderedList().run(),
    active: (editor) => editor.isActive('orderedList'),
  },
  quote: {
    run: (editor) => editor.chain().focus().toggleBlockquote().run(),
    active: (editor) => editor.isActive('blockquote'),
  },
  link: {
    run: (editor) => void link(editor),
    active: (editor) => editor.isActive('link'),
  },
  divider: {
    run: (editor) => editor.chain().focus().setHorizontalRule().run(),
  },
  // The phone's picker; index.ts takes what is chosen.
  photo: {
    run: (_, bar) =>
      bar.querySelector<HTMLInputElement>('[data-photo-file]')?.click(),
  },
  video: {
    run: (_, bar) =>
      showVideoMenu(
        bar,
        Boolean(bar.querySelector<HTMLElement>('[data-video-menu]')?.hidden)
      ),
  },
  // The phone's picker; index.ts takes what is chosen.
  videoUpload: {
    run: (_, bar) =>
      bar.querySelector<HTMLInputElement>('[data-video-file]')?.click(),
  },
  videoLink: { run: (editor) => void videoLink(editor) },
  product: { run: (editor) => addProducts(editor.view) },
  event: { run: (editor) => addEvent(editor.view) },
};

export function initToolbar(bar: HTMLElement, editor: Editor): void {
  const buttons = [
    ...bar.querySelectorAll<HTMLButtonElement>('button[data-command]'),
  ];
  for (const button of buttons) {
    const command = COMMANDS[button.dataset.command!];
    // Taking focus would close the keyboard and lose the selection.
    button.addEventListener('mousedown', (event) => event.preventDefault());
    button.addEventListener('click', () => {
      const name = button.dataset.command!;
      if (name !== 'video') showVideoMenu(bar, false);
      // "Video" has choices of its own, so what holds it stays open.
      if (name !== 'video' && name !== 'more') showMore(bar, false);
      command.run(editor, bar);
    });
  }
  // Back in the text: the menu is in the way.
  editor.on('selectionUpdate', () => {
    showVideoMenu(bar, false);
    showMore(bar, false);
  });

  const update = () => {
    for (const button of buttons) {
      const { active } = COMMANDS[button.dataset.command!];
      if (active) {
        button.setAttribute('aria-pressed', String(active(editor)));
      }
    }
  };
  editor.on('transaction', update);
  update();
}

/**
 * A phone's keyboard covers the bottom of the page without resizing it, so a
 * bar fixed there is lifted by what is covered. Returns a function that stops.
 */
export function keepAboveKeyboard(bar: HTMLElement): () => void {
  const view = window.visualViewport;
  if (!view) return () => {};
  const place = () => {
    const covered = window.innerHeight - view.height - view.offsetTop;
    bar.style.bottom = `${Math.max(0, covered)}px`;
  };
  view.addEventListener('resize', place);
  view.addEventListener('scroll', place);
  place();
  return () => {
    view.removeEventListener('resize', place);
    view.removeEventListener('scroll', place);
  };
}
