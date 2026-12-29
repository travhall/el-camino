import { describe, it, expect } from 'vitest';
import { plainText } from '../types';

describe('plainText', () => {
  // Shown as text, so an entity left in would be read out as typed.
  it('decodes the entities and drops the tags WordPress sends', () => {
    expect(
      plainText({
        rendered: 'Girl Skateboard&#8217;s <em>Mouse</em> &amp; more',
      })
    ).toBe('Girl Skateboard’s Mouse & more');
  });

  it('leaves words typed in the shop exactly as typed', () => {
    expect(plainText({ rendered: '', typed: 'Fish &amp; chips' })).toBe(
      'Fish &amp; chips'
    );
  });
});
