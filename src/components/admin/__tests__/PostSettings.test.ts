// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { Window } from 'happy-dom';
import PostSettings from '../PostSettings.astro';

describe('PostSettings', () => {
  // Under 16px an iPhone zooms in on a field, and stays zoomed.
  it('has 16px text in every field typed or picked into', async () => {
    const container = await AstroContainer.create();
    const window = new Window();
    window.document.body.innerHTML = await container.renderToString(
      PostSettings,
      {
        props: {
          content: {
            title: '',
            doc: { type: 'doc', content: [] },
            section: 'shop-news',
            event: false,
            featured: false,
            tags: [],
            summary: '',
            cover: null,
          },
          tags: [],
          bigCard: false,
          live: false,
        },
      }
    );

    const fields = [
      ...window.document.querySelectorAll(
        'select, textarea, input:not([type="checkbox"]):not([type="file"])'
      ),
    ];
    expect(fields).toHaveLength(3);
    for (const field of fields) {
      expect(field.getAttribute('class')).toContain('text-base!');
    }
  });
});
