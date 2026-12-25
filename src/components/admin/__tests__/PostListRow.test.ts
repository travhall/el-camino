/**
 * @vitest-environment node
 */
import { describe, it, expect } from 'vitest';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { Window } from 'happy-dom';
import PostListRow from '@/components/admin/PostListRow.astro';
import type { PostRow } from '@/lib/posts/listing';

const post: PostRow = {
  id: 'p1',
  title: 'Spring deck drop',
  status: 'Draft',
  date: 'Last saved Dec 24',
  section: 'New Product',
  missing: 0,
  search: '',
};

async function render(over: Partial<PostRow> = {}) {
  const container = await AstroContainer.create();
  const html = await container.renderToString(PostListRow, {
    props: { row: { ...post, ...over } },
  });
  const window = new Window();
  window.document.body.innerHTML = html;
  const link = window.document.querySelector('a')!;
  return { link, text: link.textContent!.replace(/\s+/g, ' ').trim() };
}

describe('PostListRow', () => {
  it('links to the post and says what and where it is', async () => {
    const { link, text } = await render({ summary: 'Six new boards.' });

    expect(link.getAttribute('href')).toBe('/admin/content/posts/p1');
    for (const said of ['Spring deck drop', 'Draft', 'New Product']) {
      expect(text).toContain(said);
    }
    expect(text).toContain('Last saved Dec 24');
    expect(text).toContain('Six new boards.');
  });

  it('shows the cover, or says there is none', async () => {
    const covered = await render({ cover: 'a'.repeat(32) });
    expect(covered.link.querySelector('img')!.getAttribute('src')).toContain(
      'a'.repeat(32)
    );

    const bare = await render();
    expect(bare.link.querySelector('img')).toBeNull();
    expect(bare.text).toContain('No cover');
  });

  it('keeps a legal page to its words', async () => {
    const { text } = await render({ title: 'Terms', section: undefined });
    expect(text).not.toContain('No cover');
  });

  it('calls changes not yet on the site what they are', async () => {
    const { text } = await render({
      status: 'Published · unpublished changes',
    });
    expect(text).toContain('Unpublished changes');
  });

  it('points out an event, the big card and a missing Product', async () => {
    const coming = await render({
      event: { date: '2099-01-09', day: 'Jan 9, 2099', past: false },
      bigCard: true,
      missing: 1,
    });
    expect(coming.text).toContain('Event Jan 9, 2099');
    expect(coming.text).not.toContain('(over)');
    expect(coming.text).toContain('Big card on home page');
    expect(coming.text).toContain('1 product missing');

    const past = await render({
      event: { date: '2026-01-09', day: 'Jan 9, 2026', past: true },
      missing: 2,
    });
    expect(past.text).toContain('Event Jan 9, 2026 (over)');
    expect(past.text).toContain('2 products missing');
  });
});
