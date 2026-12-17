export const NEW_TODO_TODAY_EVENT = "mk:new-todo-today";

const RETRY_MS = 100;
const GIVE_UP_MS = 3000;

let pending: ReturnType<typeof setTimeout> | undefined;

function request(): boolean {
  const detail = { handled: false };
  window.dispatchEvent(new CustomEvent(NEW_TODO_TODAY_EVENT, { detail }));
  return detail.handled;
}

/**
 * Open a fresh line on today's column. If today isn't in view, go there
 * first and keep asking until its column has slid in and loaded.
 * A newer request cancels an older one, so lines never open twice.
 */
export function newTodoToday(goToToday: () => void): void {
  clearTimeout(pending);
  if (request()) return;
  goToToday();
  const deadline = Date.now() + GIVE_UP_MS;
  const retry = () => {
    if (!request() && Date.now() < deadline) pending = setTimeout(retry, RETRY_MS);
  };
  pending = setTimeout(retry, RETRY_MS);
}
