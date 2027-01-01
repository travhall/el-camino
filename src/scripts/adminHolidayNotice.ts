// Fills "Tell visitors with a banner" from the holiday being typed, until the
// owner writes their own words. Without it the server writes the same words.
import { holidayNotice, toMonthDay } from '@/lib/admin/storefront';

function wire(form: HTMLFormElement): void {
  const words = form.querySelector<HTMLTextAreaElement>('[name="notice"]');
  if (!words) return;

  const value = (name: string) =>
    (form.elements.namedItem(name) as HTMLInputElement | null)?.value ?? '';

  /** Our words for what is in the form, or "" while something is missing. */
  const ours = () => {
    const when =
      value('type') === 'recurring'
        ? toMonthDay(
            Number(value('recurringMonth')),
            Number(value('recurringDay'))
          )
        : value('date');
    const label = value('label').trim();
    const short = value('hours') === 'short';
    const ready =
      label && when && (!short || (value('open') && value('close')));
    return ready
      ? holidayNotice({
          label,
          when,
          ...(short && { open: value('open'), close: value('close') }),
        })
      : '';
  };

  // A saved holiday may already carry our words: those still follow the fields
  let written = words.value === ours() ? words.value : '';

  const fill = (event: Event) => {
    // Their words are theirs: only an empty box or our own text is replaced
    if (event.target === words || words.value !== written) return;
    written = ours();
    words.value = written;
  };

  form.addEventListener('input', fill);
  form.addEventListener('change', fill);
}

export function init(doc: Document = document): void {
  doc
    .querySelectorAll<HTMLFormElement>('form[data-holiday-form]')
    .forEach(wire);
}
