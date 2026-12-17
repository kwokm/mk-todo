import { newTodoToday, NEW_TODO_TODAY_EVENT } from "@/lib/new-todo";

describe("newTodoToday", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  /** Count requests; answer them once `ready()` says today's column is up. */
  function column(ready: () => boolean = () => true) {
    let calls = 0;
    const listener = (e: Event) => {
      calls++;
      if (ready()) (e as CustomEvent<{ handled: boolean }>).detail.handled = true;
    };
    window.addEventListener(NEW_TODO_TODAY_EVENT, listener);
    return {
      calls: () => calls,
      stop: () => window.removeEventListener(NEW_TODO_TODAY_EVENT, listener),
    };
  }

  it("opens a line at once when today is in view, without navigating", () => {
    const col = column();
    const goToToday = vi.fn();
    newTodoToday(goToToday);
    expect(col.calls()).toBe(1);
    expect(goToToday).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1000);
    expect(col.calls()).toBe(1);
    col.stop();
  });

  it("goes to today and keeps asking until its column answers", () => {
    let loaded = false;
    const col = column(() => loaded);
    const goToToday = vi.fn();
    newTodoToday(goToToday);
    expect(goToToday).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(350);
    loaded = true;
    vi.advanceTimersByTime(100);
    const settled = col.calls();
    vi.advanceTimersByTime(1000);
    expect(col.calls()).toBe(settled);
    expect(settled).toBeGreaterThan(2);
    col.stop();
  });

  it("gives up after a few seconds", () => {
    const col = column(() => false);
    newTodoToday(vi.fn());
    vi.advanceTimersByTime(10_000);
    const final = col.calls();
    vi.advanceTimersByTime(10_000);
    expect(col.calls()).toBe(final);
    col.stop();
  });

  it("a repeated call replaces the earlier retry rather than doubling it", () => {
    const col = column(() => false);
    newTodoToday(vi.fn());
    newTodoToday(vi.fn());
    const before = col.calls();
    vi.advanceTimersByTime(100);
    // One loop asking, not two.
    expect(col.calls() - before).toBe(1);
    col.stop();
  });

  it("a repeated call that lands on today stops the earlier retry", () => {
    let loaded = false;
    const col = column(() => loaded);
    newTodoToday(vi.fn());
    loaded = true;
    newTodoToday(vi.fn());
    const answered = col.calls();
    vi.advanceTimersByTime(1000);
    expect(col.calls()).toBe(answered);
    col.stop();
  });
});
