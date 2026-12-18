// Enter leaves the empty composer focused for the next task. Only defer
// refreshes when there's an edit that could be lost.
export function isEditingTask() {
  const active = document.activeElement;
  if (!(active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement)) return false;
  if (!active.closest(".notebook-lines")) return false;
  return !active.hasAttribute("data-task-composer") || active.value !== "";
}
