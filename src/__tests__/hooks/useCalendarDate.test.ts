import { act, renderHook } from "@testing-library/react";
import { useCalendarDate } from "@/hooks/useCalendarDate";
import { formatDateKey } from "@/lib/utils";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026,11,31,23,59,59));
});
afterEach(() => vi.useRealTimers());
it("follows local midnight and catches up after sleep", () => {
  const { result } = renderHook(useCalendarDate);
  act(() => vi.advanceTimersByTime(1200));
  expect(formatDateKey(result.current.selectedDate)).toBe("2027-01-01");
  vi.setSystemTime(new Date(2027,0,3,12));
  act(() => window.dispatchEvent(new Event("focus")));
  expect(formatDateKey(result.current.selectedDate)).toBe("2027-01-03");
});
it("keeps a deliberately selected day until returning to Today", () => {
  const { result } = renderHook(useCalendarDate);
  act(() => result.current.navigate(7));
  act(() => vi.advanceTimersByTime(1200));
  expect(formatDateKey(result.current.selectedDate)).toBe("2027-01-07");
  act(() => result.current.goToday());
  expect(formatDateKey(result.current.selectedDate)).toBe("2027-01-01");
});

it("protects a draft at midnight but follows today with an empty composer", () => {
  const { result } = renderHook(useCalendarDate);
  const column = document.createElement("div");
  column.className = "notebook-lines";
  const input = document.createElement("input");
  input.dataset.taskComposer = "";
  column.append(input);
  document.body.append(column);
  try {
    input.value = "Draft";
    input.focus();
    act(() => vi.advanceTimersByTime(1200));
    expect(formatDateKey(result.current.selectedDate)).toBe("2026-12-31");
    input.value = "";
    act(() => vi.advanceTimersByTime(2100));
    expect(formatDateKey(result.current.selectedDate)).toBe("2027-01-01");
  } finally {
    column.remove();
  }
});
