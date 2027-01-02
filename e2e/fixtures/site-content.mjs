// e2e/fixtures/site-content.mjs
//
// The content every stub run starts with: one published post and the four legal
// pages, which the admin cannot make. Written over what an earlier run left.
import { getStore } from '@netlify/blobs';

const AT = '2026-01-05T18:00:00.000Z';

const record = (number, kind, slug, title, text, over = {}) => {
  const content = {
    title,
    doc: {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
    },
    section: 'shop-news',
    event: false,
    featured: false,
    tags: [],
    summary: text,
    cover: null,
    ...over,
  };
  return {
    id: `wp-${number}`,
    kind,
    slug,
    draft: content,
    published: content,
    author: 'El Camino',
    publishedAt: AT,
    modifiedAt: AT,
    updatedAt: AT,
    trashedAt: null,
  };
};

const RECORDS = [
  // A section and a tag, so the News filters have something to draw.
  record(
    990001,
    'post',
    'e2e-sample-post',
    'E2E sample post',
    'Here before every run.',
    { tags: [{ name: 'Block Party', slug: 'block-party' }] }
  ),
  ...[
    ['privacy-policy', 'Privacy Policy'],
    ['return-policy', 'Return Policy'],
    ['shipping-policy', 'Shipping Policy'],
    ['terms-and-conditions', 'Terms and Conditions'],
  ].map(([slug, title], i) =>
    record(990010 + i, 'page', slug, title, `${title} of the sample site.`)
  ),
];

export async function seedContent() {
  const posts = getStore({ name: 'posts', consistency: 'strong' });
  await Promise.all(RECORDS.map((one) => posts.setJSON(`post/${one.id}`, one)));
  // The site makes the list again from the records when there is none.
  await posts.delete('index');
}
