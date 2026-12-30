/**
 * A form whose only control is a switch saves when it is flipped. Without
 * JavaScript its Save button stays and posts as usual.
 */
export function init(doc: Document = document): () => void {
  const forms = [
    ...doc.querySelectorAll<HTMLFormElement>('form[data-autosave]'),
  ];
  for (const form of forms) {
    const save = form.querySelector<HTMLElement>('[data-autosave-button]');
    if (save) save.hidden = true;
  }
  const onChange = (event: Event) => {
    const form = (event.target as Element).closest<HTMLFormElement>(
      'form[data-autosave]'
    );
    form?.requestSubmit();
  };
  doc.addEventListener('change', onChange);
  return () => doc.removeEventListener('change', onChange);
}
