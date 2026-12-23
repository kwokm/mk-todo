import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { CommandPalette } from "@/components/CommandPalette";
import { FLASH_TODO_EVENT, type FlashTodoDetail } from "@/lib/flash";

type Result = {
  id: string;
  text: string;
  completed: boolean;
  createdAt: number;
  updatedAt: number;
  source: string;
  location: string;
};

const todo = (id: string, text: string): Result => ({
  id,
  text,
  completed: false,
  createdAt: 0,
  updatedAt: 0,
  source: "day:2026-12-02",
  location: "",
});

function controlledFetch() {
  const pending: { q: string; ok: (body: unknown) => void; fail: () => void }[] = [];
  const fetchMock = vi.fn(
    (url: string) =>
      new Promise((resolve) => {
        const q = new URL(url, "http://x").searchParams.get("q") ?? "";
        pending.push({
          q,
          ok: (body) => resolve({ ok: true, json: async () => body }),
          fail: () => resolve({ ok: false, json: async () => ({}) }),
        });
      })
  );
  vi.stubGlobal("fetch", fetchMock);
  return {
    fetchMock,
    async respond(q: string, results: Result[]) {
      await waitFor(() => expect(pending.some((p) => p.q === q)).toBe(true));
      await act(async () => pending.findLast((p) => p.q === q)!.ok({ results }));
    },
    async fail(q: string) {
      await waitFor(() => expect(pending.some((p) => p.q === q)).toBe(true));
      await act(async () => pending.findLast((p) => p.q === q)!.fail());
    },
  };
}

function renderPalette() {
  const handlers = { onClose: vi.fn(), onToday: vi.fn(), onNavigateDay: vi.fn(), onShowTab: vi.fn() };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <CommandPalette open tabs={[]} {...handlers} />
    </QueryClientProvider>
  );
  return { ...handlers, input: screen.getByRole("combobox", { name: "Search" }) };
}

describe("CommandPalette search races", () => {
  const acknowledgeFlash = (e: Event) => {
    (e as CustomEvent<FlashTodoDetail>).detail.handled = true;
  };
  beforeAll(() => {
    window.addEventListener(FLASH_TODO_EVENT, acknowledgeFlash);
    Element.prototype.scrollIntoView = vi.fn();
  });
  afterAll(() => window.removeEventListener(FLASH_TODO_EVENT, acknowledgeFlash));
  afterEach(() => vi.unstubAllGlobals());

  it("blocks selecting a stale result during debounce and clears results when input clears", async () => {
    const api = controlledFetch();
    const { input, onNavigateDay } = renderPalette();
    fireEvent.change(input, { target: { value: "milk" } });
    await api.respond("milk", [todo("a", "buy milk")]);
    await screen.findByRole("option", { name: /buy milk/ });

    // Switching to an unrelated query must not allow Enter to pick the old hit before debounce settles.
    fireEvent.change(input, { target: { value: "eggs" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onNavigateDay).not.toHaveBeenCalled();
    expect(screen.getByRole("status")).toHaveTextContent("Searching…");

    // Clearing the input immediately drops results.
    fireEvent.change(input, { target: { value: "" } });
    expect(screen.queryByRole("option", { name: /buy milk/ })).toBeNull();
  });

  it("shows Searching… rather than stale No matches while a follow-up query is debouncing or in flight", async () => {
    const api = controlledFetch();
    const { input } = renderPalette();
    fireEvent.change(input, { target: { value: "zzqq" } });
    await api.respond("zzqq", []);
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("No matches"));

    fireEvent.change(input, { target: { value: "zzqqx" } });
    expect(screen.getByRole("status")).toHaveTextContent("Searching…");
    await waitFor(() => expect(api.fetchMock).toHaveBeenLastCalledWith(expect.stringContaining("q=zzqqx")));
    expect(screen.getByRole("status")).toHaveTextContent("Searching…");

    await api.fail("zzqqx");
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Search failed"));
  });

  it("keeps results while refining a query, drops them for unrelated queries, and ignores trailing spaces", async () => {
    const api = controlledFetch();
    const { input } = renderPalette();
    fireEvent.change(input, { target: { value: "mil" } });
    await api.respond("mil", [todo("a", "buy milk")]);
    await screen.findByRole("option", { name: /buy milk/ });

    // Refining in any case keeps current hits visible while loading.
    fireEvent.change(input, { target: { value: "MILK" } });
    await waitFor(() => expect(api.fetchMock).toHaveBeenLastCalledWith(expect.stringContaining("q=MILK")));
    expect(screen.getByRole("option", { name: /buy milk/ })).toBeInTheDocument();
    await api.respond("MILK", [todo("a", "buy milk")]);

    // Trailing whitespace does not trigger a duplicate fetch.
    const callsBefore = api.fetchMock.mock.calls.length;
    fireEvent.change(input, { target: { value: "MILK  " } });
    await act(() => new Promise((r) => setTimeout(r, 200)));
    expect(api.fetchMock).toHaveBeenCalledTimes(callsBefore);

    // Switching to an unrelated query drops prior results while loading.
    fireEvent.change(input, { target: { value: "eggs" } });
    await waitFor(() => expect(api.fetchMock).toHaveBeenLastCalledWith(expect.stringContaining("q=eggs")));
    expect(screen.queryByRole("option", { name: /buy milk/ })).toBeNull();
  });
});
