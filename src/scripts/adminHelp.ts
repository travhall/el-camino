/** Opens the "?" help for the current screen (a native dialog, see AdminLayout). */
export function init(doc: Document = document): () => void {
  const button = doc.querySelector('[data-help-open]');
  const dialog = doc.querySelector<HTMLDialogElement>('#admin-help');
  if (!button || !dialog) return () => {};

  const open = () => dialog.showModal();
  button.addEventListener('click', open);
  return () => button.removeEventListener('click', open);
}
