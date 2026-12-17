import { flashTodo, FLASH_TODO_EVENT, type FlashTodoDetail } from "@/lib/flash";

describe("flashTodo", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function listen(handle: (detail: FlashTodoDetail) => void) {
    const listener = (e: Event) => handle((e as CustomEvent<FlashTodoDetail>).detail);
    window.addEventListener(FLASH_TODO_EVENT, listener);
    return () => window.removeEventListener(FLASH_TODO_EVENT, listener);
  }

  it("stops asking once a row handles it", () => {
    const seen: string[] = [];
    const stop = listen((d) => {
      seen.push(d.id);
      d.handled = true;
    });
    flashTodo("a");
    vi.advanceTimersByTime(1000);
    expect(seen).toEqual(["a"]);
    stop();
  });

  it("keeps asking until the row appears", () => {
    let calls = 0;
    let mounted = false;
    const stop = listen((d) => {
      calls++;
      if (mounted) d.handled = true;
    });
    flashTodo("a");
    vi.advanceTimersByTime(300);
    mounted = true;
    vi.advanceTimersByTime(100);
    const settled = calls;
    vi.advanceTimersByTime(1000);
    expect(calls).toBe(settled);
    expect(settled).toBeGreaterThan(2);
    stop();
  });

  it("gives up after a few seconds", () => {
    let calls = 0;
    const stop = listen(() => calls++);
    flashTodo("missing");
    vi.advanceTimersByTime(10_000);
    const final = calls;
    vi.advanceTimersByTime(10_000);
    expect(calls).toBe(final);
    stop();
  });

  it("a newer request cancels the older one", () => {
    const seen: string[] = [];
    const stop = listen((d) => seen.push(d.id));
    flashTodo("old");
    flashTodo("new");
    seen.length = 0;
    vi.advanceTimersByTime(250);
    expect(seen.every((id) => id === "new")).toBe(true);
    stop();
  });
});
