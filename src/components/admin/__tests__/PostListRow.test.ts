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
  date: 'Saved Dec 24',
  edited: '2026-12-24T18:00:00.000Z',
  section: 'New Product',
  missing: 0,
  search: '',
};

async function render(over: Partial<PostRow> = {}, onHome = false) {
  const container = await AstroContainer.create();
  const html = await container.renderToString(PostListRow, {
    props: { row: { ...post, ...over }, etag: 'e1', onHome },
  });
  const window = new Window();
  window.document.body.innerHTML = html;
  const link = window.document.querySelector('a')!;
  const menu = window.document.querySelector('[data-row-menu]')!;
  return { link, menu, text: link.textContent!.replace(/\s+/g, ' ').trim() };
}

describe('PostListRow', () => {
  it('links to the post and says what and where it is', async () => {
    const { link, text } = await render();

    expect(link.getAttribute('href')).toBe('/admin/content/posts/p1');
    for (const said of ['Spring deck drop', 'Draft', 'New Product']) {
      expect(text).toContain(said);
    }
    expect(text).toContain('Saved Dec 24');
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

  it('leaves it unsaid that a post is published, as most are', async () => {
    const { text } = await render({ status: 'Published' });
    expect(text).not.toContain('Published');
  });

  it('calls changes not yet on the site what they are', async () => {
    const { text } = await render({
      status: 'Published · unpublished changes',
    });
    expect(text).toContain('Changes not live');
  });

  it('points out an event, the big card and a missing Product', async () => {
    const coming = await render({
      event: { date: '2099-01-09', day: 'Jan 9, 2099', past: false },
      bigCard: 'picked',
      missing: 1,
    });
    expect(coming.text).toContain('Event Jan 9, 2099');
    expect(coming.text).not.toContain('· over');
    expect(coming.text).toContain('Big card · picked');
    expect(coming.text).toContain('1 product missing');

    const past = await render({
      event: { date: '2026-01-09', day: 'Jan 9, 2026', past: true },
      missing: 2,
    });
    expect(past.text).toContain('Event Jan 9, 2026 · over');
    expect(past.text).toContain('2 products missing');
  });

  it('flags a post the site has no picture for', async () => {
    expect((await render({ noCover: true })).text).toContain('No cover image');
    expect((await render()).text).toContain('No cover yet');
  });

  const actions = (menu: Awaited<ReturnType<typeof render>>['menu']) =>
    [...menu.querySelectorAll('a, button')].map((el) => el.textContent!.trim());

  const BIG = 'Make big card on home';
  const NOT_BIG = 'Stop being big card';
  it.each<[string, Partial<PostRow>, string | null]>([
    ['a draft', {}, null],
    ['a draft waiting to take it', { bigCardNext: true }, NOT_BIG],
    ['a live post', { status: 'Published' }, BIG],
    ['the newest', { status: 'Published', bigCard: 'newest' }, BIG],
    ['the picked one', { status: 'Published', bigCard: 'picked' }, NOT_BIG],
  ])('offers %s the right big card action', async (_, over, label) => {
    const { menu } = await render(over, true);
    const form = menu.querySelector('form[action="/api/admin/big-card"]');

    expect(form?.textContent!.trim() ?? null).toBe(label);
    if (label) {
      expect(form!.querySelector('[name="on"]')!.getAttribute('value')).toBe(
        label === BIG ? '1' : '0'
      );
    }
  });

  it('offers only what can be done to a draft', async () => {
    const { menu } = await render();

    expect(actions(menu)).toEqual(['Duplicate', 'Move to Trash']);
  });

  it('offers to view, discard and unpublish what is live and changed', async () => {
    const { menu } = await render({
      status: 'Published · unpublished changes',
      slug: 'spring-deck-drop',
    });

    expect(actions(menu)).toEqual([
      'View on site',
      'Duplicate',
      'Discard changes',
      'Unpublish',
      'Move to Trash',
    ]);
    expect(menu.querySelector('a')!.getAttribute('href')).toBe(
      '/news/spring-deck-drop'
    );
    // Each of these asks first, and names the post the page was drawn with.
    for (const form of menu.querySelectorAll('form')) {
      const asks = form.getAttribute('action') !== '/api/admin/post-duplicate';
      expect(form.hasAttribute('data-confirm')).toBe(asks);
      expect(form.querySelector('[name="etag"]')!.getAttribute('value')).toBe(
        'e1'
      );
    }
  });
});
