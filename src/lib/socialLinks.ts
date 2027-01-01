// src/lib/socialLinks.ts
// Netlify Blobs-backed social links with siteConfig fallback.

import { getStore } from '@netlify/blobs';
import { siteConfig } from '@/lib/site-config';

export interface SocialLink {
  platform: string; // e.g. "instagram"
  url: string;
  icon: string; // astro-icon name, e.g. "uil:instagram"
}

// Common platforms — icon auto-filled when Tyler picks from the list
export const KNOWN_PLATFORMS: Record<string, string> = {
  facebook: 'uil:facebook',
  instagram: 'uil:instagram',
  tiktok: 'uil:link',
  twitter: 'uil:twitter',
  youtube: 'uil:youtube',
  snapchat: 'uil:snapchat-ghost',
  linkedin: 'uil:linkedin',
};

/**
 * The icon to draw for a platform. Read from the platform, not from the saved
 * link: naming an icon that does not exist throws, and the footer is on every
 * page. Unicons has no TikTok, and a platform typed by hand has nothing.
 */
export function socialIcon(platform: string): string {
  const key = platform.trim().toLowerCase();
  return Object.hasOwn(KNOWN_PLATFORMS, key)
    ? KNOWN_PLATFORMS[key]
    : 'uil:link';
}

const STORE = 'shop-config';
const KEY = 'social-links';

export async function getSocialLinks(): Promise<SocialLink[]> {
  try {
    const store = getStore(STORE);
    const data = await store.get(KEY, { type: 'json' });
    if (data) return data as SocialLink[];
  } catch {
    // Blobs unavailable
  }
  return siteConfig.social as SocialLink[];
}

export async function saveSocialLinks(links: SocialLink[]): Promise<void> {
  const store = getStore(STORE);
  await store.setJSON(KEY, links);
}
