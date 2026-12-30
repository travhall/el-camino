/**
 * A post document as an HTML string, for the one place that cannot render
 * components: the legal page text the footer's policy window puts into the
 * page. Everything from the document is escaped. Photos are resized as on the
 * page; a video is a link, not a frame or a player.
 */
import { toNetlifyImageCDN } from '@/lib/image/netlifyImageCDN';
import { cloudinaryConfig, videoUrl } from './cloudinary';
import { embedFrame } from './embeds';
import { formatEventDate, formatEventTime, hasPassed } from './eventDate';
import { escapeHtml, inlineHtml } from './inline';
import { mediaPath } from './mediaPath';
import type { Block, EventAttrs, PostDoc } from './types';

const PHOTO_WIDTH = 800;

const link = (href: string, words: string) =>
  `<p><a href="${escapeHtml(href)}" target="_blank"` +
  ` rel="noopener noreferrer">${escapeHtml(words)}</a></p>`;

/** The words of an event and its link; no card, and no photo. */
function eventHtml(event: EventAttrs): string {
  const passed = hasPassed(event.date);
  const time = formatEventTime(event.start, event.end);
  const lines = [
    [formatEventDate(event.date), time].filter(Boolean).join(', '),
    event.location,
    event.description,
    passed
      ? 'This event has passed'
      : event.registrationRequired
        ? 'Registration required'
        : '',
  ];
  return (
    `<h3>${escapeHtml(event.name)}</h3>` +
    lines
      .filter(Boolean)
      .map((line) => `<p>${escapeHtml(line)}</p>`)
      .join('') +
    (event.url && !passed ? link(event.url, 'Sign up') : '')
  );
}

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
    case 'blockquote': {
      const cite = block.attrs
        ? `<cite>${escapeHtml(block.attrs.cite)}</cite>`
        : '';
      return `<blockquote>${blocksHtml(block.content)}${cite}</blockquote>`;
    }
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
      return link(href, label);
    }
    case 'event':
      return eventHtml(block.attrs);
    case 'video': {
      const cloud = cloudinaryConfig()?.cloudName;
      return cloud
        ? link(videoUrl(cloud, block.attrs.publicId), 'Watch the video')
        : '';
    }
    // Nothing for Products: their cards need the catalog and Quick View, which
    // the policy window has not.
    case 'products':
      return '';
  }
}

const blocksHtml = (blocks: Block[]): string => blocks.map(blockHtml).join('');

export const docHtml = (doc: PostDoc): string => blocksHtml(doc.content);
