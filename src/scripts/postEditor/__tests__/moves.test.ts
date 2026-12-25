// @vitest-environment happy-dom
/** "Move up" and "Move down" on the blocks that are not text. */
import { describe, it, expect, afterEach, vi, beforeEach } from 'vitest';
import type { Editor } from '@tiptap/core';
import type { Block, PostDoc } from '@/lib/posts/types';
import { createEditor } from '../index';
import { toDoc } from '../toDoc';

let editor: Editor | undefined;

const text = (words: string): Block => ({
  type: 'paragraph',
  content: [{ type: 'text', text: words }],
});
const video: Block = {
  type: 'embed',
  attrs: { provider: 'vimeo', id: '1' },
};
const picks: Block = {
  type: 'products',
  attrs: { items: [{ id: 'A', name: 'A' }], style: 'list' },
};

function open(content: Block[]) {
  document.body.innerHTML = '<div id="editor"></div>';
  const doc: PostDoc = { type: 'doc', content };
  editor = createEditor(document.getElementById('editor')!, doc, () => {});
}

const order = () => toDoc(editor!.getJSON()).content.map((one) => one.type);
const move = (block: string, name: 'Move up' | 'Move down') =>
  document
    .querySelector<HTMLButtonElement>(`${block} [aria-label="${name}"]`)!
    .click();

// A Products block asks for its cards' details; these tests are not about that.
beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('{"ok":false}'))
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  editor?.destroy();
  editor = undefined;
  document.body.innerHTML = '';
});

describe('moving a block', () => {
  it('goes up past the text above it, and back down', () => {
    open([text('one'), video, text('two')]);

    move('[data-embed]', 'Move up');
    expect(order()).toEqual(['embed', 'paragraph', 'paragraph']);

    move('[data-embed]', 'Move down');
    expect(order()).toEqual(['paragraph', 'embed', 'paragraph']);
  });

  it('keeps its settings, and can be moved again', () => {
    open([video, text('one'), picks]);

    move('[data-products]', 'Move up');
    move('[data-products]', 'Move up');

    expect(order()).toEqual(['products', 'embed', 'paragraph']);
    expect(toDoc(editor!.getJSON()).content[0]).toEqual(picks);
  });

  it('stays put at either end', () => {
    open([video, text('one'), picks]);

    move('[data-embed]', 'Move up');
    move('[data-products]', 'Move down');

    expect(order()).toEqual(['embed', 'paragraph', 'products']);
  });

  it('is undone in one step', () => {
    open([text('one'), video]);
    move('[data-embed]', 'Move up');

    editor!.commands.undo();

    expect(order()).toEqual(['paragraph', 'embed']);
  });

  it('keeps one pair of buttons however often the block is redrawn', () => {
    open([picks, video]);

    document
      .querySelector<HTMLButtonElement>(
        '[data-products] [aria-label="Grid layout"]'
      )!
      .click();

    expect(
      document.querySelectorAll('[data-products] [aria-label="Move up"]')
    ).toHaveLength(1);
  });
});
