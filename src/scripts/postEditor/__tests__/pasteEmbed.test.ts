// @vitest-environment happy-dom
/** Pasting a video or social link into the post editor. */
import { describe, it, expect, afterEach } from 'vitest';
import type { Editor } from '@tiptap/core';
import type { Block, PostDoc } from '@/lib/posts/types';
import { createEditor } from '../index';
import { toDoc } from '../toDoc';

const LINK = 'https://youtu.be/dQw4w9WgXcQ?si=x';
const EMBED = {
  type: 'embed',
  attrs: { provider: 'youtube', id: 'dQw4w9WgXcQ' },
};

const line = (text = ''): Block => ({
  type: 'paragraph',
  ...(text && { content: [{ type: 'text', text }] }),
});

let editor: Editor | undefined;

function open(...content: Block[]) {
  document.body.innerHTML = '<div id="editor"></div>';
  const doc: PostDoc = {
    type: 'doc',
    content: content.length ? content : [line()],
  };
  editor = createEditor(document.getElementById('editor')!, doc, () => {});
  return editor;
}

/** What the phone's "Paste" does: a paste event with the text on it. */
function paste(text: string) {
  const event = new Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', {
    value: { getData: (type: string) => (type === 'text/plain' ? text : '') },
  });
  editor!.view.dom.dispatchEvent(event);
}

const blocks = () => toDoc(editor!.getJSON()).content;
const json = () => JSON.stringify(blocks());
const card = () => document.querySelector<HTMLElement>('[data-embed]');

afterEach(() => {
  editor?.destroy();
  editor = undefined;
  document.body.innerHTML = '';
});

describe('a link pasted on an empty line', () => {
  it.each([LINK, `  ${LINK}\n`, 'youtu.be/dQw4w9WgXcQ'])(
    'becomes an embed: %j',
    (text) => {
      open();

      paste(text);

      expect(blocks()).toEqual([EMBED]);
    }
  );

  it('shows a labelled card with the thumbnail, never a player', () => {
    open();

    paste(LINK);

    expect(card()!.textContent).toContain('YouTube video');
    expect(card()!.querySelector('img')!.src).toBe(
      'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg'
    );
    expect(document.querySelector('iframe')).toBeNull();
  });

  it('has no thumbnail for the others', () => {
    open();

    paste('https://vimeo.com/123/abc123de');

    expect(blocks()).toEqual([
      {
        type: 'embed',
        attrs: { provider: 'vimeo', id: '123', hash: 'abc123de' },
      },
    ]);
    expect(card()!.textContent).toContain('Vimeo video');
    expect(card()!.textContent).toContain('vimeo.com/123/abc123de');
    expect(card()!.querySelector('img')).toBeNull();
  });

  // The embed must not be left selected, or the next key would replace it.
  it('leaves the cursor on the line after', () => {
    open();

    paste(LINK);
    editor!.commands.insertContent('After');

    expect(blocks()).toEqual([EMBED, line('After')]);
  });

  it('adds no line where there already is one', () => {
    open(line(), line('Below'));
    editor!.commands.setTextSelection(1);

    paste(LINK);
    editor!.commands.insertContent('> ');

    expect(blocks()).toEqual([EMBED, line('> Below')]);
  });

  it('works inside a list', () => {
    open({
      type: 'bulletList',
      content: [{ type: 'listItem', content: [line()] }],
    });
    editor!.commands.setTextSelection(3);

    paste(LINK);

    expect(blocks()[0]).toMatchObject({
      type: 'bulletList',
      content: [{ content: [EMBED, { type: 'paragraph' }] }],
    });
  });

  it('can be undone', () => {
    open();
    paste(LINK);

    editor!.commands.undo();

    expect(json()).not.toContain('embed');
  });
});

describe('a link pasted elsewhere', () => {
  it.each([LINK, ` ${LINK}\n`])('links the selected words: %j', (text) => {
    open(line('Watch this'));
    editor!.commands.setTextSelection({ from: 1, to: 11 });

    paste(text);

    expect(blocks()).toEqual([
      {
        type: 'paragraph',
        content: [
          {
            type: 'text',
            text: 'Watch this',
            marks: [{ type: 'link', attrs: { href: LINK } }],
          },
        ],
      },
    ]);
  });

  it('stays text on a line that has some', () => {
    open(line('See '));
    editor!.commands.setTextSelection(5);

    paste(LINK);

    expect(json()).not.toContain('embed');
    expect(json()).toContain(`"href":"${LINK}"`);
  });

  it.each([
    `watch ${LINK}`,
    `${LINK} is great`,
    `${LINK}\nhttps://vimeo.com/1`,
  ])('stays text when it comes with other words: %j', (text) => {
    open();

    paste(text);

    expect(json()).not.toContain('"embed"');
    expect(json()).toContain('youtu');
  });

  it('stays a link when it cannot be embedded', () => {
    open();

    paste('https://example.com/video');

    expect(json()).not.toContain('"embed"');
    expect(json()).toContain('https://example.com/video');
  });
});

describe('the card', () => {
  const remove = () =>
    card()!.querySelector<HTMLButtonElement>(
      '[aria-label="Remove YouTube video"]'
    )!;

  it('removes the embed, and undo brings it back', () => {
    open(line('Above'), EMBED as Block, line('Below'));

    remove().click();
    expect(blocks()).toEqual([line('Above'), line('Below')]);

    editor!.commands.undo();
    expect(blocks()).toEqual([line('Above'), EMBED, line('Below')]);
  });

  // Undo takes back the removal, not the paste just before it too.
  it('is undone on its own straight after pasting', () => {
    open();
    paste(LINK);

    remove().click();
    editor!.commands.undo();

    expect(blocks()).toEqual([EMBED]);
  });

  // Losing focus would close the phone's keyboard.
  it('does not take focus from the text', () => {
    open(EMBED as Block);
    const press = new MouseEvent('mousedown', {
      bubbles: true,
      cancelable: true,
    });

    remove().dispatchEvent(press);

    expect(press.defaultPrevented).toBe(true);
  });

  it('travels through copy and paste as it is', () => {
    open(EMBED as Block);
    const html = editor!.getHTML();

    editor!.commands.setContent(html);

    expect(blocks()).toEqual([EMBED]);
  });
});
