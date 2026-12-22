/**
 * The formatting bar: buttons with `data-command`, kept above the phone
 * keyboard.
 */
import type { Editor } from '@tiptap/core';
import { parseEmbedUrl } from '@/lib/posts/embeds';
import { isHref } from '@/lib/posts/validate';
import { insertEmbed } from './embed';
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

/** What was typed as a link: a web address or an email, scheme or not. */
export function asHref(typed: string): string | null {
  const text = typed.trim();
  if (isHref(text)) return text;
  // Nothing with a scheme of its own is dressed up as another.
  if (/\s|^[a-z][a-z\d+-]*:/i.test(text)) return null;
  if (/^[^@/]+@[^@/]+\.[^@/]+$/.test(text)) return `mailto:${text}`;
  return /^[^/.]+(\.[^/.]+)+(\/|$)/.test(text) ? `https://${text}` : null;
}

function link(editor: Editor) {
  const current = editor.getAttributes('link').href as string | undefined;
  const typed = window.prompt('Link address (empty to remove)', current ?? '');
  if (typed === null) return;

  const chain = editor.chain().focus().extendMarkRange('link');
  if (!typed.trim()) return void chain.unsetLink().run();
  const href = asHref(typed);
  if (!href) {
    return window.alert(
      'That link will not work. Use a web address or an email address.'
    );
  }
  // With nothing selected there is nothing to turn into a link, so write it.
  if (editor.state.selection.empty && !current) {
    chain
      .insertContent({
        type: 'text',
        text: typed.trim(),
        marks: [{ type: 'link', attrs: { href } }],
      })
      .run();
  } else {
    chain.setLink({ href }).run();
  }
}

function videoLink(editor: Editor) {
  const typed = window.prompt('Paste a link');
  if (!typed?.trim()) return;
  const embed = parseEmbedUrl(typed);
  if (!embed) {
    return window.alert(
      "That link can't be embedded. YouTube, Vimeo, Instagram and TikTok work."
    );
  }
  insertEmbed(editor.view, embed);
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

const COMMANDS: Record<string, Command> = {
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
  link: { run: link, active: (editor) => editor.isActive('link') },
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
  videoLink: { run: videoLink },
  product: { run: (editor) => addProducts(editor.view) },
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
      if (button.dataset.command !== 'video') showVideoMenu(bar, false);
      command.run(editor, bar);
    });
  }
  // Back in the text: the menu is in the way.
  editor.on('selectionUpdate', () => showVideoMenu(bar, false));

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
