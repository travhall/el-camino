// @vitest-environment node
/** The Previous and Next cards under a news post. */
import { describe, it, expect } from 'vitest';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { Window } from 'happy-dom';
import PostNav from '../PostNav.astro';

const render = async (props: Record<string, unknown>) => {
  const container = await AstroContainer.create();
  const window = new Window();
  window.document.body.innerHTML = await container.renderToString(PostNav, {
    props,
  });
  return [...window.document.querySelectorAll('a')];
};

const neighbour = (slug: string, image: string | null) => ({
  slug,
  title: `The ${slug} one`,
  image,
  category: 'Events',
});

describe('PostNav', () => {
  it('links each neighbour with its picture', async () => {
    const [prev, next] = await render({
      prev: neighbour('old', '/old.jpg'),
      next: neighbour('new', null),
    });

    expect(prev.getAttribute('href')).toBe('/news/old');
    expect(prev.textContent).toContain('Previous');
    expect(prev.textContent).toContain('The old one');
    expect(prev.textContent).toContain('Events');
    expect(prev.querySelector('img')!.getAttribute('alt')).toBe('');
    expect(next.getAttribute('href')).toBe('/news/new');
    expect(next.textContent).toContain('Next');
    expect(next.querySelector('img')).toBeNull();
  });

  it('offers all the news where there is no neighbour', async () => {
    const [prev, next] = await render({ next: neighbour('new', null) });

    expect(prev.getAttribute('href')).toBe('/news');
    expect(prev.textContent).toContain('See all news');
    expect(next.getAttribute('href')).toBe('/news/new');
  });
});
