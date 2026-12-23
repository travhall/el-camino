// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import PostPublished from '../PostPublished.astro';

const WAIT = 'The video may take a few minutes before it plays.';

async function render(hasClip: boolean, source: 'admin' | 'wordpress') {
  const container = await AstroContainer.create();
  return container.renderToString(PostPublished, {
    props: {
      source,
      url: '/news/a',
      preview: '/admin/content/posts/preview/a',
      isPage: false,
      unlisted: false,
      hasClip,
    },
  });
}

describe('PostPublished', () => {
  it.each(['admin', 'wordpress'] as const)(
    'says a clip takes a while, publishing to %s',
    async (source) => {
      expect(await render(true, source)).toContain(WAIT);
    }
  );

  it('says nothing of video without a clip', async () => {
    expect(await render(false, 'admin')).not.toContain('video');
  });
});
