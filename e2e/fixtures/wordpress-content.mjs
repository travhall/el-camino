// e2e/fixtures/wordpress-content.mjs
//
// What the stubbed WordPress holds: one post and the four legal pages, which is
// what the posts spec imports before it can switch the site to our own store.
// No images, so the import downloads nothing.
const item = (ID, slug, title, text) => ({
  ID,
  slug,
  title,
  date: '2026-01-05T12:00:00-06:00',
  modified: '2026-01-05T12:00:00-06:00',
  excerpt: `<p>${text}</p>\n`,
  content: `<p>${text}</p>`,
  author: { name: 'El Camino' },
  categories: {},
  tags: {},
});

/** A category and a tag, so the News filters have something to draw. */
const term = (ID, name, slug) => ({ [name]: { ID, name, slug } });

export const POSTS = [
  {
    ...item(
      990001,
      'e2e-imported-post',
      'E2E imported post',
      'Imported from the stubbed WordPress.'
    ),
    categories: term(990101, 'Shop News', 'shop-news'),
    tags: term(990201, 'Block Party', 'block-party'),
  },
];

export const PAGES = [
  ['privacy-policy', 'Privacy Policy'],
  ['return-policy', 'Return Policy'],
  ['shipping-policy', 'Shipping Policy'],
  ['terms-and-conditions', 'Terms and Conditions'],
].map(([slug, title], i) =>
  item(990010 + i, slug, title, `${title} from the stubbed WordPress.`)
);
