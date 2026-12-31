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

  it('puts the section at the left and the date at the right, no author', async () => {
    const shown = await header(post(filed));
    const cells = [...shown.querySelectorAll('.post-meta > *')].map((cell) =>
      cell.textContent?.trim()
    );

    expect(cells).toHaveLength(3);
    expect(cells[0]).toBe('Skate Jam');
    expect(cells[1]).toBe('');
    expect(cells[2]).toContain('2026');
    expect(shown.textContent).not.toContain('Ty');
  });

  const lead = async (over: Partial<WordPressPost>) =>
    (await header(post(over))).querySelector('.post-lead')?.textContent;

  // No apostrophe or ampersand: nothing marks it as typed.
  it('shows the summary under the title, whatever it is made of', async () => {
    expect(await lead({ excerpt: text('Bring a board.') })).toBe(
      'Bring a board.'
    );
    expect(await lead({})).toBeUndefined();
  });

  // The importer's summaries are WordPress's own cut of the text.
  it('leaves out a summary that only repeats the text', async () => {
    const content = text('The video that started it all. Then more.');

    expect(
      await lead({ excerpt: text('The video that started it all.'), content })
    ).toBeUndefined();
    expect(await lead({ excerpt: text('Cut off […]') })).toBeUndefined();
  });

  it('adds no summary to a WordPress post', async () => {
    expect(
      await lead({ doc: undefined, excerpt: text('Cut by WordPress') })
    ).toBeUndefined();
  });
});

describe('PostArticle with one event', () => {
  const withEvent = (over: Record<string, unknown> = {}) =>
    header(
      post({
        title: text('Open house'),
        doc: {
          type: 'doc',
          content: [
            {
              type: 'event',
              attrs: {
                name: 'Open house',
                date: '2999-01-09',
                start: '11:00',
                end: '15:00',
                location: 'Boyd Park',
                description: '',
                url: 'https://example.com/signup',
                registrationRequired: true,
                photo: null,
                ...over,
              },
            },
          ],
        },
      } as Partial<WordPressPost>)
    );

  it('puts when and where in the header, with the sign-up', async () => {
    const facts = (await withEvent()).querySelector('.event-facts')!;

    expect(facts.textContent).toContain('Wednesday, January 9, 2999');
    expect(facts.textContent).toContain('11:00 AM – 3:00 PM');
    expect(facts.textContent).toContain('Boyd Park');
    expect(facts.textContent).toContain('Registration required');
    expect(facts.querySelector('a')!.getAttribute('href')).toBe(
      'https://example.com/signup'
    );
    expect(
      facts.querySelector('script[type="application/ld+json"]')
    ).not.toBeNull();
  });

  it('says it has passed, and drops the sign-up link', async () => {
    const facts = (await withEvent({ date: '2000-01-01' })).querySelector(
      '.event-facts'
    )!;

    expect(facts.textContent).toContain('This event has passed');
    expect(facts.querySelector('a')).toBeNull();
  });
});

describe('PostArticle picture', () => {
  const pictured = (cover?: { width: number; height: number }) =>
    header(
      post({
        _embedded: {
          'wp:featuredmedia': [
            {
              source_url: `/media/${'a'.repeat(32)}`,
              alt_text: '',
              ...(cover && { media_details: cover }),
            },
          ],
        },
      } as unknown as Partial<WordPressPost>)
    );

  // Ours say a size only for a chosen cover. A picture borrowed from the text
  // is for listings: at the top it would show twice.
  it('shows the cover, and no picture borrowed from the text', async () => {
    const chosen = await pictured({ width: 900, height: 1200 });

    expect(chosen.querySelector('img')).not.toBeNull();
    expect((await pictured()).querySelector('img')).toBeNull();
  });

  // Chrome does not count an `opacity: 0` picture as painted until the fade
  // is under way, which cost 0.3s of LCP. From 0.001 it fades the same.
  it('fades the cover in from just above zero', async () => {
    const cover = (await pictured({ width: 900, height: 1200 })).querySelector(
      'img'
    )!;

    expect(cover.classList).toContain('opacity-[0.001]');
    expect(cover.classList).toContain('transition-opacity');
    expect(cover.classList).not.toContain('opacity-0');
  });
});
