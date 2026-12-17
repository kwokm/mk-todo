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
  retryUntilVisible(() => {
    const detail: FlashTodoDetail = { id, handled: false };
    window.dispatchEvent(new CustomEvent(FLASH_TODO_EVENT, { detail }));
    return detail.handled;
  });
}

export function flashList(tabId: string, listId: string) {
  retryUntilVisible(() => {
    const title = document.getElementById(`list-title:${tabId}:${listId}`);
    if (!title?.getClientRects().length) return false;
    title.scrollIntoView({
      block: "start",
      inline: "nearest",
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    });
    title.classList.add("animate-flash");
    title.addEventListener("animationend", () => title.classList.remove("animate-flash"), { once: true });
    return true;
  });
}

function retryUntilVisible(reveal: () => boolean) {
  clearTimeout(pending);
  const started = Date.now();

  function attempt() {
    if (!reveal() && Date.now() - started < GIVE_UP_MS) {
      pending = setTimeout(attempt, RETRY_MS);
    }
  }

  attempt();
}
