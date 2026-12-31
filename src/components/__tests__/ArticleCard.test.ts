// @vitest-environment node
/** A listing card for a post with no picture at all. */
import { describe, it, expect } from 'vitest';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { Window } from 'happy-dom';
import type { WordPressPost } from '@/lib/wordpress/types';
import ArticleCard from '../ArticleCard.astro';

const text = (rendered: string) => ({ rendered, protected: false });
const post = {
  id: 1,
  date: '2026-03-03T12:00:00Z',
  slug: 'a-post',
  title: text('A post'),
  excerpt: text(''),
  content: text(''),
  _embedded: {},
} as unknown as WordPressPost;

describe('ArticleCard photo', () => {
  const withPhoto = {
    ...post,
    _embedded: {
      'wp:featuredmedia': [
        { source_url: 'https://example.com/photo.jpg', alt_text: 'A photo' },
      ],
    },
  } as unknown as WordPressPost;

  it.each(['masonry', 'grid', 'list'])(
    'fades in from just above zero, and drops that once loaded (%s)',
    async (variant) => {
      const container = await AstroContainer.create();
      const window = new Window();
      window.document.body.innerHTML = await container.renderToString(
        ArticleCard,
        { props: { post: withPhoto, variant } }
      );

      const photo = window.document.querySelector('picture img')!;
      const classes = photo.getAttribute('class')!.split(/\s+/);
      expect(classes).toContain('opacity-[0.001]');
      expect(classes).not.toContain('opacity-0');
      expect(photo.getAttribute('data-shimmer-load-remove')).toBe(
        'opacity-[0.001]'
      );
    }
  );
});

describe('ArticleCard without a picture', () => {
  it.each(['masonry', 'grid', 'list'])(
    'repeats the mark where the picture would be (%s)',
    async (variant) => {
      const container = await AstroContainer.create();
      const window = new Window();
      window.document.body.innerHTML = await container.renderToString(
        ArticleCard,
        { props: { post, variant } }
      );

      const mark = window.document.querySelector('.card-pattern')!;
      expect(mark.getAttribute('aria-hidden')).toBe('true');
      // Not a picture stretched over the card.
      expect(window.document.querySelector('img')).toBeNull();
    }
  );
});
