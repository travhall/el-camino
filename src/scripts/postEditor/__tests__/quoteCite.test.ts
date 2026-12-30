// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from 'vitest';
import type { Editor } from '@tiptap/core';
import type { Block, PostDoc } from '@/lib/posts/types';
import { createEditor } from '../index';

let editor: Editor | undefined;
afterEach(() => {
  editor?.destroy();
  editor = undefined;
  document.body.innerHTML = '';
});

const quote = (cite?: string): Block => ({
  type: 'blockquote',
  ...(cite && { attrs: { cite } }),
  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Skate.' }] }],
});

function open(block: Block) {
  const el = document.body.appendChild(document.createElement('div'));
  const onChange = vi.fn<(doc: PostDoc) => void>();
  editor = createEditor(el, { type: 'doc', content: [block] }, onChange);
  const input = el.querySelector<HTMLInputElement>('blockquote cite input')!;
  const type = (value: string) => {
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const saved = () => onChange.mock.lastCall![0].content[0];
  return { input, type, saved };
}

describe('the name under a quote', () => {
  it('shows the saved name in its own field', () => {
    expect(open(quote('Tyler')).input.value).toBe('Tyler');
  });

  it('saves what is typed there with the quote', () => {
    const { type, saved } = open(quote());
    type('Tyler');
    expect(saved()).toEqual(quote('Tyler'));
  });

  it('saves no name once the field is emptied', () => {
    const { type, saved } = open(quote('Tyler'));
    type('');
    expect(saved()).toEqual(quote());
  });
});
