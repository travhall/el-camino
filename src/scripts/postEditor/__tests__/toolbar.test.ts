// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from 'vitest';
import type { Editor } from '@tiptap/core';
import type { PostDoc } from '@/lib/posts/types';
import { createEditor } from '../index';
import { init as initNewPost } from '../newPost';
import { asHref } from '@/lib/posts/validate';
import { initToolbar, keepAboveKeyboard } from '../toolbar';
import { toDoc } from '../toDoc';

const COMMANDS = [
  'bold',
  'italic',
  'heading',
  'subheading',
  'bulletList',
  'orderedList',
  'quote',
  'link',
  'divider',
];

let editor: Editor | undefined;

// As PostEditorBar.astro has it.
const LINK_BOX = `<dialog data-link-dialog><form>
  <h2 data-link-title></h2>
  <input data-link-address />
  <p data-link-error role="alert"></p>
  <button type="button" data-link-cancel></button>
  <button type="button" data-link-remove></button>
  <button type="submit" data-link-ok></button>
</form></dialog>`;

const part = <T extends HTMLElement = HTMLElement>(name: string) =>
  document.querySelector<T>(`[data-link-${name}]`)!;
const asking = () => part<HTMLDialogElement>('dialog').open;
const settle = () => new Promise((done) => setTimeout(done));

/** Types into the box and confirms, or with null cancels. */
async function answer(typed: string | null) {
  if (typed === null) part('cancel').click();
  else {
    part<HTMLInputElement>('address').value = typed;
    part('ok').click();
  }
  await settle();
}

function open(text = 'Words') {
  const buttons = (names: string[]) =>
    names
      .map((name) => `<button type="button" data-command="${name}"></button>`)
      .join('');
  document.body.innerHTML = `<div id="editor"></div><div id="bar">${buttons([
    ...COMMANDS,
    'video',
  ])}<div data-video-menu hidden>${buttons(['videoLink'])}</div></div>${LINK_BOX}`;
  const doc: PostDoc = {
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
  };
  editor = createEditor(document.getElementById('editor')!, doc, () => {});
  initToolbar(document.getElementById('bar')!, editor);
  return editor;
}

const button = (name: string) =>
  document.querySelector<HTMLButtonElement>(`[data-command="${name}"]`)!;
const saved = () => JSON.stringify(toDoc(editor!.getJSON()));

afterEach(() => {
  editor?.destroy();
  editor = undefined;
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('the formatting bar', () => {
  it.each([
    ['bold', '"type":"bold"'],
    ['italic', '"type":"italic"'],
    ['heading', '"level":2'],
    ['subheading', '"level":3'],
    ['bulletList', '"type":"bulletList"'],
    ['orderedList', '"type":"orderedList"'],
    ['quote', '"type":"blockquote"'],
  ])('%s applies, and shows that it is on', (name, mark) => {
    open().commands.setTextSelection({ from: 1, to: 6 });
    expect(button(name).getAttribute('aria-pressed')).toBe('false');

    button(name).click();

    expect(saved()).toContain(mark);
    expect(button(name).getAttribute('aria-pressed')).toBe('true');
  });

  it('adds a divider, which is never "on"', () => {
    open();

    button('divider').click();

    expect(saved()).toContain('horizontalRule');
    expect(button('divider').hasAttribute('aria-pressed')).toBe(false);
  });

  // Losing focus would close the phone's keyboard.
  it('does not take focus from the text', () => {
    open();
    const press = new MouseEvent('mousedown', { cancelable: true });

    button('bold').dispatchEvent(press);

    expect(press.defaultPrevented).toBe(true);
  });
});

describe('the link button', () => {
  it('links the selected words', async () => {
    open().commands.setTextSelection({ from: 1, to: 6 });

    button('link').click();
    expect(asking()).toBe(true);
    expect(part('title').textContent).toBe('Add a link');
    expect(part('remove').hidden).toBe(true);
    await answer('example.com/a');

    expect(asking()).toBe(false);
    expect(saved()).toContain('"href":"https://example.com/a"');
    expect(saved()).toContain('"text":"Words"');
  });

  it('writes the address when nothing is selected', async () => {
    open().commands.setTextSelection(6);

    button('link').click();
    await answer('shop@example.com');

    expect(saved()).toContain('"href":"mailto:shop@example.com"');
    expect(saved()).toContain('"text":"shop@example.com"');
  });

  it('shows the address there, to change or remove', async () => {
    open().commands.setTextSelection({ from: 1, to: 6 });
    button('link').click();
    await answer('https://example.com');

    editor!.commands.setTextSelection(3);
    button('link').click();
    expect(part('title').textContent).toBe('Edit link');
    expect(part<HTMLInputElement>('address').value).toBe('https://example.com');
    part('remove').click();
    await settle();

    expect(asking()).toBe(false);
    expect(saved()).not.toContain('href');
  });

  it('keeps the box open on an address that will not work', async () => {
    open().commands.setTextSelection({ from: 1, to: 6 });
    button('link').click();

    await answer('javascript:alert(1)');

    expect(asking()).toBe(true);
    expect(part('error').textContent).toBe(
      'That link will not work. Use a web address or an email address.'
    );
    await answer('');
    expect(part('error').textContent).toBe('Type or paste an address.');

    await answer(null);
    expect(saved()).not.toContain('href');
  });

  it('starts clean the next time', async () => {
    open().commands.setTextSelection({ from: 1, to: 6 });
    button('link').click();
    await answer('nope');
    await answer(null);

    button('link').click();

    expect(part('error').textContent).toBe('');
    expect(part<HTMLInputElement>('address').value).toBe('');
  });
});

describe('asHref', () => {
  it.each([
    ['https://a.com', 'https://a.com'],
    [' /shop ', '/shop'],
    ['mailto:a@b.co', 'mailto:a@b.co'],
    ['a@b.co', 'mailto:a@b.co'],
    ['www.a.com', 'https://www.a.com'],
    ['a.com/x?y=1', 'https://a.com/x?y=1'],
  ])('reads %s', (typed, href) => {
    expect(asHref(typed)).toBe(href);
  });

  it.each([
    'words',
    'two words.com',
    'javascript:alert(1)',
    'data:text/html,x',
    'tel:123',
    '//a.com',
  ])('refuses %s', (typed) => {
    expect(asHref(typed)).toBeNull();
  });
});

describe('+ Video', () => {
  const LINK = 'https://youtu.be/dQw4w9WgXcQ';
  const menu = () => document.querySelector<HTMLElement>('[data-video-menu]')!;

  /** Opens the menu, picks "Paste a link" and answers the box. */
  async function paste(typed: string | null) {
    button('video').click();
    button('videoLink').click();
    await answer(typed);
  }

  it('opens and closes its menu', () => {
    open();
    expect(menu().hidden).toBe(true);

    button('video').click();
    expect(menu().hidden).toBe(false);
    expect(button('video').getAttribute('aria-expanded')).toBe('true');

    button('video').click();
    expect(menu().hidden).toBe(true);
    expect(button('video').getAttribute('aria-expanded')).toBe('false');
  });

  it('closes the menu when the writer goes back to the text', () => {
    open();
    button('video').click();

    editor!.commands.setTextSelection(3);

    expect(menu().hidden).toBe(true);
  });

  it('adds the video after the line being written, keeping its words', async () => {
    open().commands.setTextSelection({ from: 1, to: 6 });

    await paste(` ${LINK} `);

    expect(menu().hidden).toBe(true);
    expect(toDoc(editor!.getJSON()).content).toEqual([
      { type: 'paragraph', content: [{ type: 'text', text: 'Words' }] },
      { type: 'embed', attrs: { provider: 'youtube', id: 'dQw4w9WgXcQ' } },
    ]);
  });

  it('says which links work, and adds nothing', async () => {
    open();

    await paste('https://example.com/video');

    expect(asking()).toBe(true);
    expect(part('error').textContent).toBe(
      "That link can't be embedded. YouTube, Vimeo, Instagram and TikTok work."
    );
    expect(saved()).not.toContain('embed');
  });

  it('adds nothing when dismissed', async () => {
    open();

    await paste(null);

    expect(asking()).toBe(false);
    expect(saved()).not.toContain('embed');
  });
});

describe('keepAboveKeyboard', () => {
  it('lifts the bar by what the keyboard covers, until stopped', () => {
    const view = Object.assign(new EventTarget(), {
      height: 800,
      offsetTop: 0,
    });
    vi.stubGlobal('visualViewport', view);
    vi.stubGlobal('innerHeight', 800);
    const bar = document.createElement('div');

    const stop = keepAboveKeyboard(bar);
    expect(bar.style.bottom).toBe('0px');
    view.height = 500;
    view.dispatchEvent(new Event('resize'));
    expect(bar.style.bottom).toBe('300px');
    view.offsetTop = 100;
    view.dispatchEvent(new Event('scroll'));
    expect(bar.style.bottom).toBe('200px');

    stop();
    view.height = 800;
    view.dispatchEvent(new Event('resize'));
    expect(bar.style.bottom).toBe('200px');
  });

  it('does nothing where the browser cannot say', () => {
    vi.stubGlobal('visualViewport', null);

    expect(() =>
      keepAboveKeyboard(document.createElement('div'))()
    ).not.toThrow();
  });
});

describe('New post', () => {
  const press = async () => {
    document.body.innerHTML = `<button type="button" data-new-post>New post</button>
      <p data-new-post-error hidden></p>`;
    const go = vi.fn();
    initNewPost(go);
    document.querySelector('button')!.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    return {
      go,
      error: document.querySelector<HTMLElement>('[data-new-post-error]')!,
      button: document.querySelector('button')!,
    };
  };

  it('starts a draft and opens it', async () => {
    const fetch = vi.fn(
      async () => new Response(JSON.stringify({ ok: true, id: 'abc' }))
    );
    vi.stubGlobal('fetch', fetch);

    const { go, button } = await press();

    expect(go).toHaveBeenCalledWith('/admin/content/posts/abc');
    expect(button.disabled).toBe(true);
    window.dispatchEvent(new Event('pageshow'));
    expect(button.disabled).toBe(false);
  });

  it.each([
    [401, {}, 'You are signed out. Sign in and try again.'],
    [422, { message: 'Invalid title' }, 'Invalid title'],
    [503, null, 'That could not be saved. Try again.'],
  ])('says why it could not (%i)', async (status, body, text) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify(body), { status }))
    );

    const { go, error, button } = await press();

    expect(go).not.toHaveBeenCalled();
    expect(error.hidden).toBe(false);
    expect(error.textContent).toBe(text);
    expect(button.disabled).toBe(false);
  });
});
