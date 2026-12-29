// @vitest-environment node
/** The top of a news post, as `/news/[slug]` and the preview show it. */
import { describe, it, expect } from 'vitest';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { Window } from 'happy-dom';
import type { WordPressPost } from '@/lib/wordpress/types';
import PostArticle from '../PostArticle.astro';

const text = (rendered: string) => ({ rendered, protected: false });
const post = (over: Partial<WordPressPost> = {}) =>
  ({
    id: 1,
    date: '2026-03-03T12:00:00Z',
    slug: 'a-post',
    title: text('A post'),
    excerpt: text(''),
    content: text(''),
    doc: { type: 'doc', content: [] },
    _embedded: {},
    ...over,
  }) as unknown as WordPressPost;

async function header(shown: WordPressPost) {
  const container = await AstroContainer.create();
  const window = new Window();
  window.document.body.innerHTML = await container.renderToString(PostArticle, {
    props: { post: shown },
  });
  return window.document.querySelector('header')!;
}

describe('PostArticle header', () => {
  const filed = {
    _embedded: {
      author: [{ name: 'Ty' }],
      'wp:term': [
        [{ name: 'Skate Jam', slug: 'skate-jam', taxonomy: 'category' }],
      ],
    },
  } as unknown as Partial<WordPressPost>;

  // No stand-in box: the title takes the whole row.
  it('draws no picture for a post without a cover', async () => {
    const shown = await header(post());

    expect(shown.querySelectorAll('img')).toHaveLength(0);
    expect(shown.className).not.toContain('md:grid-cols-2');
  });

  it('puts the section, then the date and author, in cells', async () => {
    const shown = await header(post(filed));
    const cells = [...shown.querySelectorAll('.post-meta > *')].map((cell) =>
      cell.textContent?.trim()
    );

    expect(cells[0]).toBe('Skate Jam');
    expect(cells[1]).toContain('2026');
    expect(cells[1]).toContain('Ty');
  });

  it('shows a summary that was typed, under the title', async () => {
    const typed = {
      rendered: 'Made',
      protected: false,
      typed: 'Bring a board',
    };
    const shown = await header(
      post({ excerpt: typed } as Partial<WordPressPost>)
    );

    expect(shown.querySelector('.post-lead')!.textContent).toBe(
      'Bring a board'
    );
    expect((await header(post())).querySelector('.post-lead')).toBeNull();
  });
});
