/**
 * The text of a post block as HTML. This is the only string a post component
 * hands to `set:html`, so everything from the document is escaped here.
 */
import type { Inline, Mark } from './types';

const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (char) => ESCAPES[char]);

const marksOf = (node: Inline): Mark[] =>
  node.type === 'text' ? (node.marks ?? []) : [];

const hrefOf = (node: Inline) =>
  marksOf(node).find((mark) => mark.type === 'link')?.attrs.href;

function styled(node: Inline): string {
  if (node.type === 'hardBreak') return '<br>';
  const has = (type: Mark['type']) =>
    marksOf(node).some((mark) => mark.type === type);
  let html = escapeHtml(node.text);
  if (has('italic')) html = `<em>${html}</em>`;
  if (has('bold')) html = `<strong>${html}</strong>`;
  return html;
}

function anchor(href: string, html: string): string {
  const external = /^https?:/i.test(href)
    ? ' target="_blank" rel="noopener noreferrer"'
    : '';
  return `<a href="${escapeHtml(href)}"${external}>${html}</a>`;
}

export function inlineHtml(content: Inline[] = []): string {
  // Neighbouring runs with the same href are one link, however they are styled.
  const runs: { href: string | undefined; html: string }[] = [];
  for (const node of content) {
    const href = hrefOf(node);
    const last = runs.at(-1);
    if (last && last.href === href) last.html += styled(node);
    else runs.push({ href, html: styled(node) });
  }
  return runs
    .map(({ href, html }) => (href === undefined ? html : anchor(href, html)))
    .join('');
}
