/**
 * What a "saved" banner says: not only that it worked, but what customers see
 * now. Read from what is stored after the save, never from the form.
 */
import { formatMonthDay } from '@/lib/shopStatus';
import type { FlashTone } from './ui';

export interface SavedMessage {
  tone: FlashTone;
  text: string;
}

export function saleSaved(shown: boolean): SavedMessage {
  return shown
    ? { tone: 'success', text: 'Sale link is on. It is in the site menu.' }
    : {
        tone: 'neutral',
        text: 'Sale link is off. It is hidden from the site menu.',
      };
}

export function bannerSaved(banner: {
  state: 'live' | 'expired' | 'off';
  text: string;
  /** "YYYY-MM-DD" */
  expiresAt: string | null;
}): SavedMessage {
  if (banner.state === 'live') {
    const stops = banner.expiresAt
      ? ` It stops on ${formatMonthDay(banner.expiresAt.slice(5))}.`
      : '';
    return {
      tone: 'success',
      text: `Banner is on. It shows across the top of the site.${stops}`,
    };
  }
  if (banner.state === 'expired') {
    return {
      tone: 'warning',
      text: 'Banner saved, but its end date has passed, so customers do not see it.',
    };
  }
  const kept = banner.text ? ' The message is kept.' : '';
  return {
    tone: 'neutral',
    text: `Banner is off. Customers do not see it.${kept}`,
  };
}

/** `says` is the sentence the site shows, such as "Open now, until 7pm". */
export function statusSaved(says: string): SavedMessage {
  return { tone: 'success', text: `Saved. Customers now see: “${says}”` };
}
