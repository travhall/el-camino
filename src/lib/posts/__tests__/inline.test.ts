import { describe, it, expect } from 'vitest';
import { inlineHtml } from '@/lib/posts/inline';
import type { Inline, Mark } from '@/lib/posts/types';

const text = (value: string, ...marks: Mark[]): Inline => ({
  type: 'text',
  text: value,
  ...(marks.length && { marks }),
});
const link = (href: string): Mark => ({ type: 'link', attrs: { href } });
const bold: Mark = { type: 'bold' };
const italic: Mark = { type: 'italic' };

describe('inlineHtml', () => {
  it('returns nothing for a block with no content', () => {
    expect(inlineHtml(undefined)).toBe('');
    expect(inlineHtml([])).toBe('');
  });

  it('escapes text', () => {
    expect(inlineHtml([text('<script>x</script>')])).toBe(
      '&lt;script&gt;x&lt;/script&gt;'
    );
    expect(inlineHtml([text(`Ben & Jerry's "best"`)])).toBe(
      'Ben &amp; Jerry&#39;s &quot;best&quot;'
    );
  });

  it('escapes the href as an attribute value', () => {
    const html = inlineHtml([text('x', link('/a" onclick="alert(1)&b=<'))]);

    expect(html).toBe(
      '<a href="/a&quot; onclick=&quot;alert(1)&amp;b=&lt;">x</a>'
    );
  });

  it('nests bold and italic inside a link, whatever order the marks come in', () => {
    expect(inlineHtml([text('hi', italic, link('/shop'), bold)])).toBe(
      '<a href="/shop"><strong><em>hi</em></strong></a>'
    );
  });

  it('turns a hard break into <br>', () => {
    expect(inlineHtml([text('a'), { type: 'hardBreak' }, text('b')])).toBe(
      'a<br>b'
    );
  });

  it.each(['https://example.com/x', 'http://example.com', 'HTTPS://x.test'])(
    'opens the external link %s in a new tab',
    (href) => {
      expect(inlineHtml([text('x', link(href))])).toBe(
        `<a href="${href}" target="_blank" rel="noopener noreferrer">x</a>`
      );
    }
  );

  it.each(['/news', 'mailto:shop@example.com'])(
    'keeps the link %s in the same tab',
    (href) => {
      expect(inlineHtml([text('x', link(href))])).toBe(
        `<a href="${href}">x</a>`
      );
    }
  );

  it('keeps one link around runs that differ only in style', () => {
    const html = inlineHtml([
      text('read ', link('/a')),
      text('this', link('/a'), bold),
      text(' and ', link('/a')),
      text('that', link('/b')),
      text('.'),
    ]);

    expect(html).toBe(
      '<a href="/a">read <strong>this</strong> and </a><a href="/b">that</a>.'
    );
  });
});
