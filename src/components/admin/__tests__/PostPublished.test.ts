// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import PostPublished from '../PostPublished.astro';

const WAIT = 'The video may take a few minutes before it plays.';

async function render(hasClip: boolean) {
  const container = await AstroContainer.create();
  return container.renderToString(PostPublished, {
    props: {
      url: '/news/a',
      isPage: false,
      unlisted: false,
      hasClip,
    },
  });
}

describe('PostPublished', () => {
  it('says a clip takes a while', async () => {
    expect(await render(true)).toContain(WAIT);
  });

  it('says nothing of video without a clip', async () => {
    expect(await render(false)).not.toContain('video');
  });
});
