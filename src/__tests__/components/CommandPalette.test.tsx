import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { CommandPalette } from "@/components/CommandPalette";
import { FLASH_TODO_EVENT, type FlashTodoDetail } from "@/lib/flash";
import type { Tab } from "@/lib/types";

type Result = {
  id: string;
  text: string;
  completed: boolean;
  createdAt: number;
  updatedAt: number;
  source: string;
  location: string;
};

const todo = (id: string, text: string, source = "day:2026-12-02", location = ""): Result => ({
  id,
  text,
  completed: false,
  createdAt: 0,
  updatedAt: 0,
  source,
  location,
});

/** A fetch whose responses the test releases one request at a time. */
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
    /** Resolve the latest request for `q`. */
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

function renderPalette(props: Partial<Parameters<typeof CommandPalette>[0]> = {}) {
  const handlers = {
    onClose: vi.fn(),
    onToday: vi.fn(),
    onNavigateDay: vi.fn(),
    onShowTab: vi.fn(),
  };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <CommandPalette open tabs={[]} {...handlers} {...props} />
    </QueryClientProvider>
  );
  return { ...handlers, input: screen.getByRole("combobox", { name: "Search" }) };
}

const status = () => screen.getByRole("status");
const optionNames = () => screen.queryAllByRole("option").map((o) => o.textContent);

describe("CommandPalette", () => {
  // No TodoItem is mounted in these tests. Acknowledge the flash as the
  // destination row would, so retries cannot outlive the jsdom window.
  function acknowledgeFlash(event: Event) {
    (event as CustomEvent<FlashTodoDetail>).detail.handled = true;
  }
  beforeAll(() => {
    window.addEventListener(FLASH_TODO_EVENT, acknowledgeFlash);
    // jsdom has no layout, so no scrollIntoView.
    Element.prototype.scrollIntoView = vi.fn();
  });
  afterAll(() => window.removeEventListener(FLASH_TODO_EVENT, acknowledgeFlash));
  afterEach(() => vi.unstubAllGlobals());

  it("only shows priority on open named-list search results", async () => {
    const { respond } = controlledFetch();
    const { input } = renderPalette();
    fireEvent.change(input, { target: { value: "Bag" } });
    const result = { ...todo("a", "Bag", "list:home:chores", "Home / Chores"), priority: 2 };
    await respond("Bag", [result, { ...result, id: "b", text: "Bag packed", completed: true }]);
    expect(await screen.findAllByRole("option")).toHaveLength(2);
    expect(screen.getAllByText("Priority")).toHaveLength(1);
  });

  describe("commands", () => {
    const tabs: Tab[] = [
      { id: "t1", name: "Work" } as Tab,
      { id: "t2", name: "Home" } as Tab,
    ];

    it("jumps to a date before task results load", async () => {
      controlledFetch();
      const { input, onNavigateDay } = renderPalette();
      fireEvent.change(input, { target: { value: "9/16/27" } });
      expect(screen.getByRole("option", { name: /Sep 16, 2027/ })).toHaveAttribute("aria-selected", "true");
      fireEvent.keyDown(input, { key: "Enter" });
      expect(onNavigateDay).toHaveBeenCalledWith(new Date(2027, 8, 16));
    });

    it("finds empty lists across tabs and distinguishes identical titles", async () => {
      vi.stubGlobal("fetch", vi.fn(async (url: string) => {
        const tabId = url.split("/")[3];
        return { ok: true, json: async () => url.startsWith("/api/search")
          ? { results: [] }
          : [{ id: "l1", name: "Groceries", tabId, sortOrder: 0 }] };
      }));
      const { input, onShowTab } = renderPalette({ tabs });
      fireEvent.change(input, { target: { value: "grocer" } });
      const home = await screen.findByRole("option", { name: /Groceries.*Home/ });
      expect(screen.getByRole("option", { name: /Groceries.*Work/ })).toBeVisible();
      fireEvent.click(home);
      expect(onShowTab).toHaveBeenCalledWith("t2", "l1");
    });

    it("lists Today, New todo and every tab before anything is typed", () => {
      controlledFetch();
      renderPalette({ tabs });
      const names = optionNames();
      expect(names).toHaveLength(4);
      [/^Today/, /^New todo/, /^Work/, /^Home/].forEach((name, i) =>
        expect(names[i]).toMatch(name)
      );
    });

    it("filters by label and keywords, case-insensitively", async () => {
      controlledFetch();
      const { input } = renderPalette({ tabs });
      await userEvent.type(input, "WO");
      expect(screen.getAllByRole("option")).toHaveLength(1);
      expect(screen.getByRole("option", { name: /Work/ })).toBeInTheDocument();

      await userEvent.clear(input);
      await userEvent.type(input, "add");
      expect(screen.getByRole("option", { name: /New todo/ })).toBeInTheDocument();
      expect(screen.getAllByRole("option")).toHaveLength(1);
    });

    it("Enter runs the active command and closes", async () => {
      controlledFetch();
      const { input, onShowTab, onClose } = renderPalette({ tabs });
      await userEvent.type(input, "home");
      await userEvent.keyboard("{Enter}");
      expect(onShowTab).toHaveBeenCalledWith("t2");
      expect(onClose).toHaveBeenCalled();
    });

    it("ArrowDown moves the active option and stops at the end", async () => {
      controlledFetch();
      const { input, onShowTab } = renderPalette({ tabs });
      await userEvent.click(input);
      await userEvent.keyboard("{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}");
      const home = screen.getByRole("option", { name: /Home/ });
      expect(home).toHaveAttribute("aria-selected", "true");
      expect(input).toHaveAttribute("aria-activedescendant", home.id);
      await userEvent.keyboard("{ArrowUp}{Enter}");
      expect(onShowTab).toHaveBeenCalledWith("t1");
    });
  });

  describe("search", () => {
    it("shows Searching… then results, and picking a day result navigates and flashes it", async () => {
      const api = controlledFetch();
      const { input, onNavigateDay, onClose } = renderPalette();
      const flashed: string[] = [];
      const onFlash = (e: Event) => flashed.push((e as CustomEvent<{ id: string }>).detail.id);
      window.addEventListener(FLASH_TODO_EVENT, onFlash);

      await userEvent.type(input, "milk");
      await waitFor(() => expect(status()).toHaveTextContent("Searching…"));
      await api.respond("milk", [todo("a", "buy milk")]);

      const option = await screen.findByRole("option", { name: /buy milk/ });
      expect(status()).toHaveTextContent(/^1 result$/);
      fireEvent.click(option);
      expect(onNavigateDay).toHaveBeenCalledWith(new Date(2026, 11, 2));
      expect(onClose).toHaveBeenCalled();
      expect(flashed).toEqual(["a"]);
      window.removeEventListener(FLASH_TODO_EVENT, onFlash);
    });

    it("picking a list result shows its tab", async () => {
      const api = controlledFetch();
      const { input, onShowTab } = renderPalette();
      await userEvent.type(input, "eggs");
      await api.respond("eggs", [todo("b", "eggs", "list:t9:l1", "Home · Groceries")]);
      fireEvent.click(await screen.findByRole("option", { name: /eggs.*Home · Groceries/ }));
      expect(onShowTab).toHaveBeenCalledWith("t9");
    });

    it("reports a failed search", async () => {
      const api = controlledFetch();
      const { input } = renderPalette();
      await userEvent.type(input, "boom");
      await api.fail("boom");
      await waitFor(() => expect(status()).toHaveTextContent("Search failed"));
    });

    it("says Searching…, not No matches, while a follow-up to a zero-result search is in flight", async () => {
      const api = controlledFetch();
      const { input } = renderPalette();
      await userEvent.type(input, "zzqq");
      await api.respond("zzqq", []);
      await waitFor(() => expect(status()).toHaveTextContent("No matches"));

      await userEvent.type(input, "x");
      await waitFor(() =>
        expect(api.fetchMock).toHaveBeenLastCalledWith(expect.stringContaining("q=zzqqx"))
      );
      expect(status()).toHaveTextContent("Searching…");

      await api.respond("zzqqx", []);
      await waitFor(() => expect(status()).toHaveTextContent("No matches"));
    });

    it("never reports No matches for text the debounce hasn't searched yet", async () => {
      const api = controlledFetch();
      const { input } = renderPalette();
      await userEvent.type(input, "zzqq");
      await api.respond("zzqq", []);
      await waitFor(() => expect(status()).toHaveTextContent("No matches"));
      fireEvent.change(input, { target: { value: "zzqqy" } });
      expect(status()).toHaveTextContent("Searching…");
    });

    it("says Searching… at once for a first query that matches no command", async () => {
      controlledFetch();
      renderPalette();
      fireEvent.change(screen.getByRole("combobox"), { target: { value: "zzqq" } });
      expect(screen.queryAllByRole("option")).toHaveLength(0);
      expect(status()).toHaveTextContent("Searching…");
      expect(status()).not.toHaveClass("sr-only");
    });

    it("clears results the moment the input clears", async () => {
      const api = controlledFetch();
      const { input } = renderPalette();
      await userEvent.type(input, "milk");
      await api.respond("milk", [todo("a", "buy milk")]);
      await screen.findByRole("option", { name: /buy milk/ });

      fireEvent.change(input, { target: { value: "" } });
      expect(screen.queryByRole("option", { name: /buy milk/ })).toBeNull();
    });

    it("doesn't carry results from a cleared search into an unrelated one", async () => {
      const api = controlledFetch();
      const { input } = renderPalette();
      await userEvent.type(input, "milk");
      await api.respond("milk", [todo("a", "buy milk")]);
      await screen.findByRole("option", { name: /buy milk/ });

      await userEvent.clear(input);
      await userEvent.type(input, "eggs");
      await waitFor(() =>
        expect(api.fetchMock).toHaveBeenLastCalledWith(expect.stringContaining("q=eggs"))
      );
      expect(screen.queryByRole("option", { name: /buy milk/ })).toBeNull();
      expect(status()).toHaveTextContent("Searching…");
    });

    it("cannot select an unrelated previous hit during debounce", async () => {
      const api = controlledFetch();
      const { input, onNavigateDay } = renderPalette();
      await userEvent.type(input, "milk");
      await api.respond("milk", [todo("a", "buy milk")]);
      await screen.findByRole("option", { name: /buy milk/ });

      fireEvent.change(input, { target: { value: "eggs" } });
      fireEvent.keyDown(input, { key: "Enter" });
      expect(onNavigateDay).not.toHaveBeenCalled();
      expect(status()).toHaveTextContent("Searching…");
    });

    it("keeps results on screen while refining the same search", async () => {
      const api = controlledFetch();
      const { input } = renderPalette();
      await userEvent.type(input, "mil");
      await api.respond("mil", [todo("a", "buy milk")]);
      await screen.findByRole("option", { name: /buy milk/ });

      await userEvent.type(input, "k");
      await waitFor(() =>
        expect(api.fetchMock).toHaveBeenLastCalledWith(expect.stringContaining("q=milk"))
      );
      expect(screen.getByRole("option", { name: /buy milk/ })).toBeInTheDocument();
    });

    it("ignores trailing spaces instead of searching again", async () => {
      const api = controlledFetch();
      const { input } = renderPalette();
      await userEvent.type(input, "milk");
      await api.respond("milk", [todo("a", "buy milk")]);
      await screen.findByRole("option", { name: /buy milk/ });

      await userEvent.type(input, "  ");
      // Outlast the debounce.
      await act(() => new Promise((r) => setTimeout(r, 300)));
      expect(api.fetchMock).toHaveBeenCalledTimes(1);
      expect(status()).toHaveTextContent(/^1 result$/);
    });

    it("keeps results while refining in a different case", async () => {
      const api = controlledFetch();
      const { input } = renderPalette();
      await userEvent.type(input, "mil");
      await api.respond("mil", [todo("a", "buy milk")]);
      await screen.findByRole("option", { name: /buy milk/ });

      await userEvent.clear(input);
      await userEvent.type(input, "MILK");
      await waitFor(() =>
        expect(api.fetchMock).toHaveBeenLastCalledWith(expect.stringContaining("q=MILK"))
      );
      expect(screen.getByRole("option", { name: /buy milk/ })).toBeInTheDocument();
    });

    it("arrowing through an empty list still selects results once they load", async () => {
      const api = controlledFetch();
      const { input } = renderPalette();
      // Matches no command, so the list is empty while the search is pending.
      await userEvent.type(input, "zzqq");
      await waitFor(() => expect(api.fetchMock).toHaveBeenCalled());
      expect(input).not.toHaveAttribute("aria-activedescendant");

      await userEvent.keyboard("{ArrowDown}{ArrowUp}{ArrowDown}");
      expect(input).not.toHaveAttribute("aria-activedescendant");

      await api.respond("zzqq", [todo("a", "zzqq first")]);
      const option = await screen.findByRole("option", { name: /zzqq first/ });
      expect(option).toHaveAttribute("aria-selected", "true");
      expect(input).toHaveAttribute("aria-activedescendant", option.id);
    });
  });

  describe("closing", () => {
    it("returns focus to the opener without scrolling", async () => {
      controlledFetch();
      const opener = document.createElement("button");
      document.body.appendChild(opener);
      opener.focus();
      const focus = vi.spyOn(opener, "focus");

      const client = new QueryClient();
      const ui = (open: boolean) => (
        <QueryClientProvider client={client}>
          <CommandPalette
            open={open}
            tabs={[]}
            onClose={vi.fn()}
            onToday={vi.fn()}
            onNavigateDay={vi.fn()}
            onShowTab={vi.fn()}
          />
        </QueryClientProvider>
      );
      const { rerender } = render(ui(true));
      await waitFor(() => expect(screen.getByRole("combobox")).toHaveFocus());
      rerender(ui(false));
      await waitFor(() => expect(focus).toHaveBeenCalledWith({ preventScroll: true }));
      opener.remove();
    });
  });
});
