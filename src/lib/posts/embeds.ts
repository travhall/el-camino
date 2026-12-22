/**
 * Video and social links pasted into the post editor, and the frames that
 * play them. The editor runs this in the browser, so no server-only imports.
 */
import type { EmbedProvider } from './types';

export interface Embed {
  provider: EmbedProvider;
  id: string;
  hash?: string;
}

interface EmbedFrame {
  src: string;
  href: string;
  title: string;
  aspect: '16/9' | '9/16' | '4/5';
  label: string;
}

const ID = /^[\w-]{1,64}$/;
const HASH = /^[a-f0-9]{6,20}$/;
const NUMBER = /^\d+$/;
const INSTAGRAM_ID = /^(p|reel)-[\w-]+$/;
const SCHEME = /^[a-z][a-z\d+.-]*:/i;

/**
 * Whether `embedFrame` can build URLs from these values. `parsePostContent`
 * asks the same question, so no stored block can fail a page render.
 */
export function isEmbed({ provider, id, hash }: Embed): boolean {
  return (
    ID.test(id) &&
    (provider !== 'instagram' || INSTAGRAM_ID.test(id)) &&
    (hash === undefined || HASH.test(hash))
  );
}

function vimeo(id: string, hash: string | undefined): Embed | null {
  if (!NUMBER.test(id)) return null;
  return { provider: 'vimeo', id, ...(hash !== undefined && { hash }) };
}

/** Hosts are compared whole, so a lookalike domain never matches. */
function read({ hostname, pathname, searchParams }: URL): Embed | null {
  const path = pathname.split('/').filter(Boolean);
  const [first = '', second = '', third = ''] = path;

  switch (hostname) {
    case 'youtu.be':
      return path.length === 1 ? { provider: 'youtube', id: first } : null;
    case 'youtube.com':
    case 'www.youtube.com':
    case 'm.youtube.com':
      if (path.length === 1 && first === 'watch') {
        return { provider: 'youtube', id: searchParams.get('v') ?? '' };
      }
      return path.length === 2 && (first === 'shorts' || first === 'embed')
        ? { provider: 'youtube', id: second }
        : null;
    case 'vimeo.com':
    case 'www.vimeo.com':
      // An unlisted video's hash is a path segment, or `?h=` on some links.
      return path.length <= 2
        ? vimeo(first, path[1] ?? searchParams.get('h') ?? undefined)
        : null;
    case 'player.vimeo.com':
      return path.length === 2 && first === 'video'
        ? vimeo(second, searchParams.get('h') ?? undefined)
        : null;
    case 'instagram.com':
    case 'www.instagram.com':
      return path.length === 2 && (first === 'p' || first === 'reel')
        ? { provider: 'instagram', id: `${first}-${second}` }
        : null;
    case 'tiktok.com':
    case 'www.tiktok.com':
    case 'm.tiktok.com':
      return path.length === 3 &&
        first.startsWith('@') &&
        second === 'video' &&
        NUMBER.test(third)
        ? { provider: 'tiktok', id: third }
        : null;
    default:
      return null;
  }
}

export function parseEmbedUrl(input: string): Embed | null {
  const text = input.trim();
  // One link and nothing else. `URL` would take the words after a link into
  // its query, and join two lines into one address.
  if (/\s/.test(text)) return null;
  let url: URL;
  try {
    // A link pasted without a scheme is https; `read` still checks the host.
    url = new URL(SCHEME.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  const embed = read(url);
  return embed && isEmbed(embed) ? embed : null;
}

export const youtubeThumbnail = (id: string): string =>
  `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

/** Takes stored values, so it checks them again before building any URL. */
export function embedFrame(embed: Embed): EmbedFrame {
  if (!isEmbed(embed)) throw new Error('Invalid embed');
  const { provider, id, hash } = embed;

  switch (provider) {
    case 'youtube':
      return {
        src: `https://www.youtube-nocookie.com/embed/${id}`,
        href: `https://www.youtube.com/watch?v=${id}`,
        title: 'YouTube video',
        aspect: '16/9',
        label: 'View on YouTube',
      };
    case 'vimeo':
      return {
        src: `https://player.vimeo.com/video/${id}${hash ? `?h=${hash}` : ''}`,
        href: `https://vimeo.com/${id}${hash ? `/${hash}` : ''}`,
        title: 'Vimeo video',
        aspect: '16/9',
        label: 'View on Vimeo',
      };
    case 'instagram': {
      // `isEmbed` has checked that the id is `p-CODE` or `reel-CODE`.
      const kind = id.startsWith('reel-') ? 'reel' : 'p';
      const code = id.slice(kind.length + 1);
      const href = `https://www.instagram.com/${kind}/${code}/`;
      return {
        src: `${href}embed/`,
        href,
        title: kind === 'reel' ? 'Instagram reel' : 'Instagram post',
        aspect: '4/5',
        label: 'View on Instagram',
      };
    }
    case 'tiktok':
      return {
        src: `https://www.tiktok.com/player/v1/${id}`,
        // The author's name is not stored; TikTok finds the video by id.
        href: `https://www.tiktok.com/@/video/${id}`,
        title: 'TikTok video',
        aspect: '9/16',
        label: 'View on TikTok',
      };
  }
}
