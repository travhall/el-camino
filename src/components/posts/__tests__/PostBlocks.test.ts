// @vitest-environment node
/** Heading levels in a post body: the title above it is the page's only h1. */
import { describe, expect, it } from 'vitest';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { Window } from 'happy-dom';
import PostBlocks from '../PostBlocks.astro';

const heading = (level: 2 | 3, text: string) => ({
  type: 'heading' as const,
  attrs: { level },
  content: [{ type: 'text' as const, text }],
});

async function headings(blocks: unknown[]) {
  const container = await AstroContainer.create();
  const window = new Window();
  window.document.body.innerHTML = await container.renderToString(PostBlocks, {
    props: { blocks },
  });
  return [...window.document.querySelectorAll('h2, h3')].map((h) => [
    h.tagName,
    h.textContent,
    h.classList.contains('subheading'),
  ]);
}

describe('PostBlocks headings', () => {
  it('raises a subheading with no heading above it, keeping its look', async () => {
    expect(await headings([heading(3, 'First'), heading(3, 'Second')])).toEqual(
      [
        ['H2', 'First', true],
        ['H2', 'Second', true],
      ]
    );
  });

  it('leaves a subheading under a heading as it is', async () => {
    expect(
      await headings([
        heading(3, 'Early'),
        heading(2, 'Section'),
        heading(3, 'Part'),
      ])
    ).toEqual([
      ['H2', 'Early', true],
      ['H2', 'Section', false],
      ['H3', 'Part', false],
    ]);
  });
});
