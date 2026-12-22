// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { Window } from 'happy-dom';
import PostEditorBar from '../PostEditorBar.astro';

async function render(videoUploads: boolean) {
  const container = await AstroContainer.create();
  const window = new Window();
  window.document.body.innerHTML = await container.renderToString(
    PostEditorBar,
    { props: { videoUploads } }
  );
  const all = (selector: string) => [
    ...window.document.querySelectorAll(selector),
  ];
  return all;
}

const choices = (all: Awaited<ReturnType<typeof render>>) =>
  all('[data-video-menu] button').map((one) => one.textContent?.trim());

describe('PostEditorBar', () => {
  it('offers to upload a clip, above pasting a link', async () => {
    const all = await render(true);

    expect(choices(all)).toEqual(['Upload a clip', 'Paste a link']);
    expect(all('[data-video-menu]')[0].getAttribute('class')).toContain(
      'flex-col'
    );
    const input = all('[data-video-file]')[0];
    expect(input.getAttribute('accept')).toBe('video/*');
    expect(input.hasAttribute('multiple')).toBe(false);
  });

  it('offers only the link while video uploads are not set up', async () => {
    const all = await render(false);

    expect(choices(all)).toEqual(['Paste a link']);
    expect(all('[data-video-file]')).toHaveLength(0);
  });
});
