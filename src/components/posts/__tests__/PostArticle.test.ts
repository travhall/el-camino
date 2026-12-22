// @vitest-environment node
/** The top of a news post, as `/news/[slug]` and the preview show it. */
import { describe, it, expect } from 'vitest';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { Window } from 'happy-dom';
import { EL_CAMINO_LOGO_DATA_URI } from '@/lib/constants/assets';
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

describe('PostArticle without a cover', () => {
  // Not an empty box, which on a phone sits above the title.
  it('shows the logo in the picture’s place', async () => {
    const images = (await header(post())).querySelectorAll('img');

    expect([...images].map((image) => image.getAttribute('src'))).toEqual([
      EL_CAMINO_LOGO_DATA_URI,
    ]);
    expect(images[0].getAttribute('alt')).toBe('');
  });
});
