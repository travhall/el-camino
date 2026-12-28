import { describe, it, expect } from 'vitest';
import { pickupButton } from '../pickupEmail';

const order = { name: 'Pat Pickup', short: 'BBBB2222' };

describe('pickupButton', () => {
  it('offers the ready email first', () => {
    expect(pickupButton(order)).toEqual({
      kind: 'ready',
      label: 'Send ready email',
      ariaLabel: 'Email Pat Pickup that their order is ready',
      confirm: 'Email Pat Pickup that order #BBBB2222 is ready for pickup?',
      line: '',
    });
  });

  it('offers a reminder once they have been told', () => {
    expect(
      pickupButton({ ...order, readyOn: 'Sat, Dec 26, 3:05 PM CST' })
    ).toEqual({
      kind: 'reminder',
      label: 'Send reminder',
      ariaLabel: 'Email Pat Pickup a reminder about their order',
      confirm:
        'Email Pat Pickup a reminder that order #BBBB2222 is waiting for pickup? The ready email went on Sat, Dec 26, 3:05 PM CST.',
      line: 'Sent Sat, Dec 26, 3:05 PM CST',
    });
  });

  it('says when the last reminder went, so it is not sent twice by accident', () => {
    const button = pickupButton({
      ...order,
      readyOn: 'Sat, Dec 26, 3:05 PM CST',
      remindedOn: 'Mon, Dec 28, 10:00 AM CST',
    });

    expect(button.confirm).toContain(
      'The last reminder went on Mon, Dec 28, 10:00 AM CST.'
    );
    expect(button.line).toBe(
      'Sent Sat, Dec 26, 3:05 PM CST · Reminded Mon, Dec 28, 10:00 AM CST'
    );
  });
});
