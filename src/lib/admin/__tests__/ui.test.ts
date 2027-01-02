import { describe, it, expect } from 'vitest';
import {
  buttonClasses,
  inputClasses,
  flashClasses,
  flashRole,
  type FlashTone,
} from '../ui';

describe('buttonClasses', () => {
  it('defaults to a medium primary button', () => {
    const c = buttonClasses();
    expect(c).toContain('bg-(--ui-button-surface)');
    expect(c).toContain('py-1.5 px-4');
    expect(c).not.toContain('w-full');
  });

  it('keeps a 44px touch target below lg for every variant and size', () => {
    for (const variant of [
      'primary',
      'secondary',
      'outline',
      'quiet-danger',
    ] as const) {
      for (const size of ['sm', 'md'] as const) {
        expect(
          buttonClasses({ variant, size }),
          `${variant}/${size}`
        ).toContain('min-h-11 lg:min-h-0');
      }
    }
  });

  it('has a secondary button that shows on a filled row', () => {
    // --border-primary is the row colour, so an outline button vanishes there.
    const c = buttonClasses({ variant: 'secondary' });
    expect(c).toContain('bg-(--surface-tertiary)');
    expect(c).not.toContain('border-(--border-primary)');
    expect(c).toContain('min-h-11 lg:min-h-0');
  });

  it('gives each variant a different look', () => {
    const all = (
      ['primary', 'secondary', 'outline', 'quiet-danger'] as const
    ).map((v) => buttonClasses({ variant: v }));
    expect(new Set(all).size).toBe(all.length);
    expect(buttonClasses({ variant: 'quiet-danger' })).toContain(
      'border-dashed'
    );
  });

  it('never sets two border widths on one button', () => {
    for (const variant of [
      'primary',
      'secondary',
      'outline',
      'quiet-danger',
    ] as const) {
      const widths = buttonClasses({ variant })
        .split(' ')
        .filter((t) => /^border(-[0-9])?$/.test(t));
      expect(widths, variant).toHaveLength(1);
    }
  });

  it('can fill its container and be small', () => {
    expect(buttonClasses({ fullWidth: true })).toContain('w-full');
    expect(buttonClasses({ size: 'sm' })).toContain('py-1 px-3');
  });
});

describe('inputClasses', () => {
  it('fills the width unless told not to', () => {
    expect(inputClasses()).toContain('w-full');
    expect(inputClasses({ block: false })).not.toContain('w-full');
  });

  it('has a compact size for table rows', () => {
    expect(inputClasses({ size: 'sm' })).toContain('px-2 py-1.5');
    expect(inputClasses({ size: 'md' })).toContain('px-3 py-2');
  });

  it('has one focus ring and a disabled look', () => {
    const c = inputClasses();
    expect(c).toContain('focus:ring-(--content-body)/30');
    expect(c).toContain('disabled:opacity-40');
  });
});

describe('flash tones', () => {
  const tones: FlashTone[] = [
    'success',
    'info',
    'warning',
    'danger',
    'neutral',
  ];

  it('uses only --status tokens, one set per tone', () => {
    for (const tone of tones) {
      const c = flashClasses(tone);
      expect(c, tone).toContain(`--status-${tone}-bg`);
      expect(c, tone).toContain(`--status-${tone}-border`);
      expect(c, tone).toContain(`--status-${tone}-text`);
    }
  });

  it('interrupts only for warnings and errors', () => {
    expect(flashRole('danger')).toBe('alert');
    expect(flashRole('warning')).toBe('alert');
    expect(flashRole('success')).toBe('status');
    expect(flashRole('info')).toBe('status');
    expect(flashRole('neutral')).toBe('status');
  });
});
