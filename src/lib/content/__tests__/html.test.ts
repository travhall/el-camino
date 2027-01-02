import { describe, it, expect } from 'vitest';
import { htmlToText, stripUnsafeHtml } from '../html';

describe('stripUnsafeHtml', () => {
  it('neutralizes data:text/html URIs', () => {
    const result = stripUnsafeHtml(
      '<img src="data:text/html,<script>alert(1)</script>">'
    );
    expect(result).not.toContain('data:text/html');
  });

  it('neutralizes data:application/javascript URIs', () => {
    const result = stripUnsafeHtml(
      '<a href="data:application/javascript,alert(1)">x</a>'
    );
    expect(result).not.toContain('data:application/javascript');
  });

  it('still neutralizes javascript: URIs', () => {
    const result = stripUnsafeHtml('<a href="javascript:alert(1)">x</a>');
    expect(result).not.toContain('javascript:alert');
  });

  it('does not alter legitimate data:image/* URIs', () => {
    const input = '<img src="data:image/png;base64,iVBORw0KGgo=">';
    expect(stripUnsafeHtml(input)).toBe(input);
  });

  it('drops inline event handlers', () => {
    expect(
      stripUnsafeHtml(`<p onclick="x()">a</p><img src="b" onerror='y()'>`)
    ).toBe('<p>a</p><img src="b">');
  });

  it('leaves ordinary formatting alone', () => {
    const input = '<p><strong>a</strong> <em>b</em></p><ul><li>c</li></ul>';
    expect(stripUnsafeHtml(input)).toBe(input);
  });

  it('still strips <script> tags', () => {
    const result = stripUnsafeHtml('<script>alert(1)</script>');
    expect(result).not.toContain('<script>');
  });
});

describe('htmlToText', () => {
  it('gives the words, without tags and entities', () => {
    expect(
      htmlToText(
        '<p>Girl&#8217;s second video &amp; more&nbsp;&#x2014; <em>Mouse</em>. [&hellip;]</p>\n'
      )
    ).toBe('Girl\u2019s second video & more \u2014 Mouse. [\u2026]');
  });

  it('decodes each entity once, and leaves unknown ones', () => {
    expect(htmlToText('&amp;lt; &foo; &#1114112;')).toBe(
      '&lt; &foo; &#1114112;'
    );
  });
});
