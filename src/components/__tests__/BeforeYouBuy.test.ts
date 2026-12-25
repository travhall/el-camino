/**
 * Render tests for BeforeYouBuy, the blocks under the product info that open in
 * place (they replaced three popups and the size guide).
 *
 * @vitest-environment node
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { Window } from 'happy-dom';
import BeforeYouBuy from '@/components/BeforeYouBuy.astro';
import { getLegalPages } from '@/lib/content/source';
import { siteConfig } from '@/lib/site-config';

vi.mock('@/lib/content/source', () => ({ getLegalPages: vi.fn() }));

const policy = {
  slug: 'return-policy',
  title: { rendered: 'Return Policy' },
  content: {
    rendered:
      '<script>alert(1)</script><p onclick="steal()">All sales are final.</p><p>Second paragraph.</p>',
  },
};

async function render(props: Record<string, unknown> = {}) {
  const container = await AstroContainer.create();
  const html = await container.renderToString(BeforeYouBuy, { props });
  const window = new Window();
  window.document.body.innerHTML = html;
  return { html, page: window.document };
}

const row = (page: Window['document'], name: string) =>
  Array.from(page.querySelectorAll('details')).find(
    (d) => d.querySelector('summary')?.textContent?.trim() === name
  )!;

beforeEach(() => {
  vi.mocked(getLegalPages).mockResolvedValue([policy] as never);
});

describe('BeforeYouBuy', () => {
  it('has three rows when there is no size chart, all closed', async () => {
    const { page } = await render();
    const rows = Array.from(page.querySelectorAll('details'));

    expect(
      rows.map((d) => d.querySelector('summary')!.textContent!.trim())
    ).toEqual(['All sales final', 'Local pickup available', 'Secure checkout']);
    expect(rows.some((d) => d.hasAttribute('open'))).toBe(false);
  });

  it('leads with the size guide when the product has a chart', async () => {
    const { page } = await render({ sizeGuide: 'bottoms' });
    const rows = Array.from(page.querySelectorAll('details'));

    expect(
      rows.map((d) => d.querySelector('summary')!.textContent!.trim())
    ).toEqual([
      'Size guide',
      'All sales final',
      'Local pickup available',
      'Secure checkout',
    ]);
    expect(rows[0].id).toBe('size-guide-panel');
    expect(rows[0].hasAttribute('open')).toBe(false);
    expect(rows[0].querySelector('thead')!.textContent).toContain('Inseam');
  });

  // The legal page's own styles are page-sized: they swamped the panel
  it('does not set the policy in page type', async () => {
    const { page } = await render();

    expect(
      row(page, 'All sales final').querySelector('.wp-content-block')
    ).toBeNull();
  });

  it('shows the whole return policy, with scripts and handlers removed', async () => {
    const { html, page } = await render();
    const body = row(page, 'All sales final').textContent;

    expect(body).toContain('All sales are final.');
    expect(body).toContain('Second paragraph.');
    expect(html).not.toContain('alert(1)');
    expect(html).not.toContain('onclick');
  });

  it('links to the policy page when the policy cannot be read', async () => {
    vi.mocked(getLegalPages).mockResolvedValue([]);
    const { page } = await render();

    expect(
      row(page, 'All sales final').querySelector(
        'a[href="/legal/return-policy"]'
      )
    ).not.toBeNull();
  });

  it.each(['\n  ', '<p></p>', '<p>&nbsp;</p>\n'])(
    'links to the policy page when the policy is only %j',
    async (rendered) => {
      vi.mocked(getLegalPages).mockResolvedValue([
        { ...policy, content: { rendered } },
      ] as never);
      const { page } = await render();

      expect(
        row(page, 'All sales final').querySelector(
          'a[href="/legal/return-policy"]'
        )
      ).not.toBeNull();
    }
  );

  it('says how pickup works, and gives the address, phone and email', async () => {
    const { page } = await render();
    const pickup = row(page, 'Local pickup available');
    const { contact } = siteConfig;

    expect(pickup.textContent).toContain('Choose Store Pick Up at checkout.');
    expect(pickup.textContent).toContain('about 2 hours');
    const hrefs = Array.from(pickup.querySelectorAll('a')).map((a) =>
      a.getAttribute('href')
    );
    expect(
      hrefs.some((h) => h!.startsWith('https://maps.google.com/?q='))
    ).toBe(true);
    expect(hrefs).toContain(`tel:${contact.phone.number}`);
    expect(hrefs).toContain(`mailto:${contact.email}`);
    expect(pickup.textContent).toContain(contact.address.street);
    for (const link of siteConfig.social) {
      expect(hrefs).not.toContain(link.url);
    }
  });

  it('shows the live open badge and the week in as few lines as it takes', async () => {
    const { page } = await render();
    const pickup = row(page, 'Local pickup available');
    const lines = Array.from(pickup.querySelectorAll('[data-days]'));

    expect(pickup.querySelector('[data-open-status-badge]')).not.toBeNull();
    expect(lines.length).toBeLessThan(7);
    expect(
      lines.flatMap((li) => li.getAttribute('data-days')!.split(' '))
    ).toEqual([
      'Monday',
      'Tuesday',
      'Wednesday',
      'Thursday',
      'Friday',
      'Saturday',
      'Sunday',
    ]);
  });

  // Line breaks in the source are dropped from the page: the spaces must be real
  it('keeps the spaces inside the address and the help line', async () => {
    const { page } = await render();
    const { address, phone, email } = siteConfig.contact;

    expect(
      row(page, 'Local pickup available').querySelector('address a')!
        .textContent
    ).toContain(`${address.city}, ${address.state} ${address.zip}`);
    expect(
      row(page, 'Secure checkout').querySelector('p:last-of-type')!.textContent
    ).toContain(`Need help? ${phone.display} or ${email}`);
  });

  it('says what the secure checkout popup said, word for word', async () => {
    const { page } = await render();
    const text = row(page, 'Secure checkout').textContent!.replace(/\s+/g, ' ');

    for (const sentence of [
      'Your information is always protected',
      'SSL Encrypted',
      'Every page on this site uses 256-bit SSL encryption. Your personal and payment data is protected in transit.',
      'Powered by Square',
      'Payments are processed by Square — a PCI-DSS compliant payment provider. We never store your card details.',
      '100% Skater Owned',
      "We're a small local skate shop. If anything goes wrong with your order, we'll make it right — no runaround.",
      'Need help?',
      siteConfig.contact.phone.display,
      siteConfig.contact.email,
    ]) {
      expect(text).toContain(sentence);
    }
  });
});
