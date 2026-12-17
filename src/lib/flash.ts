export const FLASH_TODO_EVENT = "mk:flash-todo";

export interface FlashTodoDetail {
  id: string;
  /** Set by the TodoItem that scrolled itself into view and flashed. */
  handled: boolean;
}

const RETRY_MS = 100;
const GIVE_UP_MS = 4000;

let pending: ReturnType<typeof setTimeout> | undefined;

/**
 * Ask the todo with `id` to scroll into view and flash. Navigation, tab
 * switches, data loading and the mobile sheet opening all land at different
 * moments, so keep asking until a visible row answers — or give up quietly.
 * A newer request cancels an older one.
 */
export function flashTodo(id: string): void {
  clearTimeout(pending);
  const started = Date.now();

  function attempt() {
    const detail: FlashTodoDetail = { id, handled: false };
    window.dispatchEvent(new CustomEvent(FLASH_TODO_EVENT, { detail }));
    if (!detail.handled && Date.now() - started < GIVE_UP_MS) {
      pending = setTimeout(attempt, RETRY_MS);
    }
  }

  attempt();
}
