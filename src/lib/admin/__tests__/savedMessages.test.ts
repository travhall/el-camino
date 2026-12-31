import { describe, expect, it } from 'vitest';
import { bannerSaved, saleSaved, statusSaved } from '../savedMessages';

describe('what a save says', () => {
  it('says whether the Sale link shows', () => {
    expect(saleSaved(true)).toEqual({
      tone: 'success',
      text: 'Sale link is on. It is in the site menu.',
    });
    expect(saleSaved(false).text).toContain('Sale link is off.');
  });

  it('says whether customers see the banner, and until when', () => {
    const banner = { text: 'Closed Friday', expiresAt: null };
    expect(bannerSaved({ ...banner, state: 'live' }).text).toBe(
      'Banner is on. It shows across the top of the site.'
    );
    expect(
      bannerSaved({ ...banner, state: 'live', expiresAt: '2027-01-02' }).text
    ).toContain('It stops on January 2.');
    expect(bannerSaved({ ...banner, state: 'off' }).text).toBe(
      'Banner is off. Customers do not see it. The message is kept.'
    );
    expect(bannerSaved({ ...banner, text: '', state: 'off' }).text).toBe(
      'Banner is off. Customers do not see it.'
    );
    expect(bannerSaved({ ...banner, state: 'expired' }).tone).toBe('warning');
  });

  it('quotes what the site says about opening', () => {
    expect(statusSaved('Open now, until 7pm').text).toBe(
      'Saved. Customers now see: “Open now, until 7pm”'
    );
  });
});
