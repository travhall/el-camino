/** Cleaning HTML before it is written into a page, and reading its words. */

/**
 * What goes to `set:html` is built from text that is already encoded. This is
 * the second lock: if an encoding step is ever missed, no script runs. It drops
 * scripts, inline event handlers and javascript: addresses, and leaves the rest.
 * cSpell:ignore xlink formaction
 */
export function stripUnsafeHtml(html: string): string {
  if (!html) return html;
  return (
    html
      // Drop <script>...</script> and standalone <script ... />
      .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, '')
      .replace(/<script\b[^>]*\/?>/gi, '')
      // Drop inline event handler attributes: on*="..." | on*='...' | on*=value
      .replace(/\s+on[a-z]+\s*=\s*"(?:[^"]*)"/gi, '')
      .replace(/\s+on[a-z]+\s*=\s*'(?:[^']*)'/gi, '')
      .replace(/\s+on[a-z]+\s*=\s*[^\s>]+/gi, '')
      // Neutralize javascript:/vbscript:/data:(html|javascript) URIs in any attribute
      .replace(
        /(href|src|xlink:href|formaction|action|poster)\s*=\s*"\s*(?:(?:javascript|vbscript):|data:(?:text\/html|application\/javascript))[^"]*"/gi,
        '$1="#"'
      )
      .replace(
        /(href|src|xlink:href|formaction|action|poster)\s*=\s*'\s*(?:(?:javascript|vbscript):|data:(?:text\/html|application\/javascript))[^']*'/gi,
        "$1='#'"
      )
  );
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  hellip: '\u2026',
};

/**
 * The words of an HTML fragment, for a meta description. The result is plain
 * text: it must be escaped again before it goes into markup.
 */
export function htmlToText(html: string): string {
  return html
    .replace(/<[^>]*>/g, '')
    .replace(
      /&(?:#x([\da-f]+)|#(\d+)|([a-z]+));/gi,
      (entity, hex, dec, name) => {
        if (name) return NAMED_ENTITIES[name] ?? entity;
        const code = hex ? parseInt(hex, 16) : Number(dec);
        return code <= 0x10ffff ? String.fromCodePoint(code) : entity;
      }
    )
    .replace(/\s+/g, ' ')
    .trim();
}
