/**
 * A post document as an HTML string, for the one place that cannot render
 * components: the legal page text the footer's policy window puts into the
 * page. Everything from the document is escaped. Photos are resized as on the
 * page; a video is a link, not a frame.
 */
import { toNetlifyImageCDN } from '@/lib/image/netlifyImageCDN';
import { embedFrame } from './embeds';
import { escapeHtml, inlineHtml } from './inline';
import { mediaPath } from './mediaPath';
import type { Block, PostDoc } from './types';

const PHOTO_WIDTH = 800;

function blockHtml(block: Block): string {
  switch (block.type) {
    case 'paragraph':
      return `<p>${inlineHtml(block.content)}</p>`;
    case 'heading': {
      const tag = block.attrs.level === 2 ? 'h2' : 'h3';
      return `<${tag}>${inlineHtml(block.content)}</${tag}>`;
    }
    case 'bulletList':
    case 'orderedList': {
      const tag = block.type === 'bulletList' ? 'ul' : 'ol';
      const items = block.content.map(
        (item) => `<li>${blocksHtml(item.content)}</li>`
      );
      return `<${tag}>${items.join('')}</${tag}>`;
    }
    case 'blockquote':
      return `<blockquote>${blocksHtml(block.content)}</blockquote>`;
    case 'horizontalRule':
      return '<hr>';
    case 'photo': {
      const { mediaId, width, height, alt, caption } = block.attrs;
      const src = toNetlifyImageCDN(mediaPath(mediaId), PHOTO_WIDTH, {
        fit: null,
      });
      const words = caption
        ? `<figcaption>${escapeHtml(caption)}</figcaption>`
        : '';
      return (
        `<figure><img src="${escapeHtml(src)}" width="${Number(width)}"` +
        ` height="${Number(height)}" alt="${escapeHtml(alt)}" loading="lazy">` +
        `${words}</figure>`
      );
    }
    case 'embed': {
      const { href, label } = embedFrame(block.attrs);
      return (
        `<p><a href="${escapeHtml(href)}" target="_blank"` +
        ` rel="noopener noreferrer">${escapeHtml(label)}</a></p>`
      );
    }
    // Nothing for an uploaded video until plan 260, nor for Products: their
    // cards need the catalog and Quick View, which the policy window has not.
    case 'video':
    case 'products':
      return '';
  }
}

const blocksHtml = (blocks: Block[]): string => blocks.map(blockHtml).join('');

export const docHtml = (doc: PostDoc): string => blocksHtml(doc.content);
