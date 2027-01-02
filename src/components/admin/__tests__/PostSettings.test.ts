// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { Window } from 'happy-dom';
import { DEFAULT_SECTIONS } from '@/lib/posts/sections';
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
          sections: DEFAULT_SECTIONS,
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

  it('shows where the posts of a removed section went', async () => {
    const container = await AstroContainer.create();
    const window = new Window();
    window.document.body.innerHTML = await container.renderToString(
      PostSettings,
      {
        props: {
          content: {
            title: '',
            doc: { type: 'doc', content: [] },
            section: 'contest',
            event: false,
            featured: false,
            tags: [],
            summary: '',
            cover: null,
          },
          tags: [],
          sections: {
            list: [
              { slug: 'shop-news', name: 'Shop News' },
              { slug: 'team', name: 'Team' },
            ],
            moved: { contest: 'team' },
          },
          bigCard: false,
          live: false,
        },
      }
    );
    const options = [...window.document.querySelectorAll('select option')];
    expect(options.map((option) => option.textContent.trim())).toEqual([
      'Shop News',
      'Team',
    ]);
    expect(options[1].hasAttribute('selected')).toBe(true);
  });
});
