import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { TodoItem } from "@/components/TodoItem";
import {
  CHECKLIST_ITEM_MAX_LENGTH,
  CHECKLIST_MAX_ITEMS,
  NOTES_MAX_LENGTH,
  applyDetails,
  type DetailsPatch,
} from "@/lib/details";
import type { ChecklistItem, DayTodosResponse, Todo } from "@/lib/types";
const classesOf = (el: Element) => Array.from(el.classList);

vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), info: vi.fn() }),
}));

const DATE = "2026-12-06";
const SOURCE = `day:${DATE}`;
const DAY = ["dayTodos", DATE];

const item = (id: string, done = false, text = `Item ${id}`): ChecklistItem => ({ id, text, done });

const todo = (fields: Partial<Todo> = {}): Todo => ({
  id: "t1",
  text: "Pack for the trip",
  completed: false,
  createdAt: "2026-12-01T00:00:00Z",
  updatedAt: "2026-12-01T00:00:00Z",
  ...fields,
});

let client: QueryClient;
let patches: DetailsPatch[];

/** A server that stores each PATCH and answers with the todo as stored. */
function serve(stored: Todo) {
  patches = [];
  let current = stored;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method !== "PATCH") return { ok: true, json: async () => [] };
      const body = JSON.parse(init.body as string) as DetailsPatch;
      patches.push(body);
      current = applyDetails(current, body);
      return { ok: true, json: async () => current };
    })
  );
}

/** A row reading its todo from the day's cache, as a column does. */
function Row({ id, source }: { id: string; source?: string }) {
  const { data } = useQuery<DayTodosResponse>({
    queryKey: DAY,
    queryFn: () => new Promise(() => {}),
    enabled: false,
  });
  const found = data?.todos.find((t) => t.id === id);
  return found ? (
    <TodoItem todo={found} source={source} onUpdate={vi.fn()} onDelete={vi.fn()} />
  ) : null;
}

function renderRow(
  fields: Partial<Todo> = {},
  { overlay = false, handlers = {} as Record<string, () => void> } = {}
) {
  const t = todo(fields);
  serve(t);
  client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  client.setQueryData<DayTodosResponse>(DAY, { date: DATE, todos: [t] });
  const view = render(
    <QueryClientProvider client={client}>
      {/* Stands in for the sortable wrapper, whose listeners start a drag. */}
      <div data-testid="sortable" {...handlers}>
        <Row id={t.id} source={overlay ? undefined : SOURCE} />
      </div>
    </QueryClientProvider>
  );
  const row = view.container.querySelector<HTMLElement>(`[data-todo-id="${t.id}"]`)!;
  return { row, user: userEvent.setup() };
}

const cached = () => client.getQueryData<DayTodosResponse>(DAY)!.todos[0];
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const panel = () => screen.queryByRole("group", { name: "Details" });
const indicator = () => screen.queryByRole("button", { name: /^Details:/ });
const field = (name: string | RegExp) => screen.getByRole("textbox", { name });
const checkbox = (name: string) => screen.getByRole("checkbox", { name });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("a row's details at rest", () => {
  it("leaves a plain row clean: no count, no glyph, Add details tucked away", () => {
    const { row } = renderRow();

    expect(indicator()).not.toBeInTheDocument();
    expect(panel()).not.toBeInTheDocument();
    // The text holds only the text.
    expect(screen.getByText("Pack for the trip").childElementCount).toBe(0);
    const add = button("Add details");
    expect(add).toHaveAttribute("aria-expanded", "false");
    expect(classesOf(add)).toContain("mouse:opacity-0");
    expect(row.textContent).toBe("Pack for the trip");
  });

  it("shows a checklist's quiet done/total after the text, spoken in full", () => {
    renderRow({ checklist: [item("a", true), item("b", true), item("c"), item("d"), item("e")] });

    const count = button("Details: 2 of 5 subtasks done");
    expect(count).toHaveTextContent(/^2\/5$/);
    expect(count).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByText("Pack for the trip").parentElement).toContainElement(count);
    // At rest, never hidden, in the quiet meta tone.
    expect(classesOf(count)).not.toContain("row-reveal");
    expect(classesOf(count)).toEqual(expect.arrayContaining(["text-xs", "tabular-nums", "text-muted-foreground"]));
    // A row with details opens them from the count, not from another control.
    expect(screen.queryByRole("button", { name: "Add details" })).not.toBeInTheDocument();
  });

  it("turns the count the completion colour once every subtask is done", () => {
    renderRow({ checklist: [item("a", true), item("b", true)] });

    const count = button("Details: 2 of 2 subtasks done");
    expect(classesOf(count)).toContain("text-purple-400/80");
    expect(classesOf(count)).not.toContain("text-muted-foreground");
  });

  it("dims a done todo's text, never the indicator after it", () => {
    const { row } = renderRow({ completed: true, notes: "Gate 4", checklist: [item("a", true), item("b")] });

    const text = screen.getByText("Pack for the trip");
    expect(classesOf(text)).toEqual(expect.arrayContaining(["opacity-50", "line-through"]));
    const count = button("Details: 1 of 2 subtasks done, with notes");
    expect(text).not.toContainElement(count);
    // Nothing between the indicator and the row fades or strikes it.
    for (let el: HTMLElement | null = count; el && el !== row.parentElement; el = el.parentElement) {
      expect(classesOf(el).filter((c) => /^opacity-|line-through/.test(c))).toEqual([]);
    }
    expect(classesOf(count)).toContain("text-muted-foreground");
  });

  it("marks notes alone with the details glyph, and notes beside a checklist in its label", () => {
    renderRow({ notes: "Gate 4" });
    const glyph = button("Details: Notes");
    expect(glyph.textContent).toBe("");
    expect(glyph.querySelector("svg")).toBeInTheDocument();
  });

  it("says a checklist with notes has notes too", () => {
    renderRow({ notes: "Gate 4", checklist: [item("a")] });
    expect(button("Details: 0 of 1 subtask done, with notes")).toHaveTextContent("0/1");
  });

  it("keeps a heading clean, offering no details", () => {
    renderRow({ text: "# Morning" });

    expect(screen.queryByRole("button", { name: "Add details" })).not.toBeInTheDocument();
    expect(screen.getByText("Morning").childElementCount).toBe(0);
  });

  it("still shows a heading's details in its bar, in the bar's own case", () => {
    renderRow({ text: "# Morning", checklist: [item("a")] });

    const count = button("Details: 0 of 1 subtask done");
    expect(screen.getByText("Morning").parentElement).toContainElement(count);
    expect(classesOf(count)).toEqual(expect.arrayContaining(["normal-case", "font-normal", "tracking-normal"]));
  });

  it("only shows the count where the row can't open, as on the drag overlay", () => {
    renderRow({ checklist: [item("a")] }, { overlay: true });

    expect(indicator()).not.toBeInTheDocument();
    expect(screen.getByRole("img", { name: "0 of 1 subtask done" })).toHaveTextContent("0/1");
    expect(screen.queryByRole("button", { name: "Add details" })).not.toBeInTheDocument();
  });

  it("offers nothing to a todo still waiting for its id", () => {
    renderRow({ id: "temp-1" });
    expect(screen.queryByRole("button", { name: "Add details" })).not.toBeInTheDocument();
  });
});

describe("opening and closing the details", () => {
  it("opens from the count without editing the todo's text, and closes from it", async () => {
    const { user } = renderRow({ checklist: [item("a")] });

    await user.click(button("Details: 0 of 1 subtask done"));
    const count = button("Details: 0 of 1 subtask done");
    expect(count).toHaveAttribute("aria-expanded", "true");
    expect(count).toHaveAttribute("aria-controls", panel()!.id);
    expect(screen.queryByRole("textbox", { name: "" })).not.toBeInTheDocument();
    expect(screen.getByText("Pack for the trip")).toBeInTheDocument();
    // Opening to read leaves focus where it was.
    expect(count).toHaveFocus();

    await user.click(count);
    expect(panel()).not.toBeInTheDocument();
    expect(count).toHaveAttribute("aria-expanded", "false");
  });

  it("lets the user choose a note or a subtask without opening the keyboard", async () => {
    const { user } = renderRow();

    await user.click(button("Add details"));
    expect(panel()).toBeInTheDocument();
    expect(button("Add details")).toHaveAttribute("aria-expanded", "true");
    expect(button("Add note")).toBeVisible();
    expect(field("Add subtask")).toBeInTheDocument();
  });

  it("keeps Add details in sight while it holds an empty panel open, so it can close it", async () => {
    const { user } = renderRow();
    const add = button("Add details");

    await user.click(add);
    expect(add).toHaveAttribute("aria-expanded", "true");
    await user.click(add);
    expect(panel()).not.toBeInTheDocument();
    expect(add).toHaveAttribute("aria-expanded", "false");
  });

  it("closes on Escape from the keyboard and hands focus back to Add details", async () => {
    const { user } = renderRow();

    button("Add details").focus();
    await user.keyboard("{Enter}");
    expect(button("Add details")).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(panel()).not.toBeInTheDocument();
    expect(button("Add details")).toHaveFocus();
  });

  it("hands focus back to the count when closed from inside", async () => {
    const { user } = renderRow({ checklist: [item("a")] });

    await user.click(button("Details: 0 of 1 subtask done"));
    await user.click(checkbox("Item a"));
    await user.keyboard("{Escape}");
    expect(panel()).not.toBeInTheDocument();
    expect(indicator()).toHaveFocus();
  });

  it("is reached by Tab in reading order: complete, count, then the row's actions, then the panel", async () => {
    const { user } = renderRow({ notes: "Gate 4", checklist: [item("a")] });
    await user.click(button(/^Details:/));
    (document.activeElement as HTMLElement).blur();

    const order = [
      button("Mark complete"),
      button(/^Details:/),
      button("Open notes"),
      button(/^Priority and focus/),
      button("Move to another day or list"),
      button("Delete todo"),
    ];
    for (const el of order) {
      await user.tab();
      expect(el).toHaveFocus();
    }
    // The notes are read, not a stop of their own: Edit notes, then the checklist.
    for (const next of [
      () => button("Edit notes"),
      () => checkbox("Item a"),
      () => field("Subtask 1"),
      () => button("Delete subtask 1"),
      () => field("Add subtask"),
    ]) {
      await user.tab();
      expect(next()).toHaveFocus();
    }
  });
});

describe("notes", () => {
  it("saves on leaving the field, and the row then shows it has notes", async () => {
    const { user } = renderRow();

    await user.click(button("Add details"));
    await user.click(button("Add note"));
    await user.type(field("Notes"), "Gate 4, seat 12A");
    await user.tab();

    expect(patches).toEqual([{ notes: "Gate 4, seat 12A" }]);
    await waitFor(() => expect(cached().notes).toBe("Gate 4, seat 12A"));
    expect(button("Details: Notes")).toHaveAttribute("aria-expanded", "true");
    // Add details gives way to the indicator.
    expect(screen.queryByRole("button", { name: "Add details" })).not.toBeInTheDocument();
  });

  it("saves on ⌘/Ctrl+Enter", async () => {
    const { user } = renderRow();

    await user.click(button("Add details"));
    await user.click(button("Add note"));
    await user.type(field("Notes"), "Bring passport{Control>}{Enter}{/Control}");
    expect(patches).toEqual([{ notes: "Bring passport" }]);
    // The notes read once saved, focus on Edit notes, beside them.
    await waitFor(() => expect(button("Edit notes")).toHaveFocus());
    expect(screen.getByText("Bring passport")).toBeInTheDocument();
  });

  it("reads as markdown at rest, and edits as the text written", async () => {
    const { user } = renderRow({ notes: "**Gate** 4\n\nsee [map](https://example.com/map)" });

    await user.click(button("Details: Notes"));
    expect(screen.queryByRole("textbox", { name: "Notes" })).not.toBeInTheDocument();
    expect(screen.getByText("Gate").tagName).toBe("STRONG");
    expect(screen.getByRole("link", { name: "map" })).toHaveAttribute("href", "https://example.com/map");

    await user.click(screen.getByText("Gate"));
    const editing = field("Notes");
    expect(editing.tagName).toBe("TEXTAREA");
    expect(editing).toHaveFocus();
    expect(editing).toHaveValue("**Gate** 4\n\nsee [map](https://example.com/map)");
  });

  it("never wraps its links in a control: the notes are text, Edit notes their own button", async () => {
    const { user } = renderRow({ notes: "see [map](https://example.com/map) and [gate](https://example.com/gate)" });
    await user.click(button("Details: Notes"));

    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(2);
    for (const link of links) {
      // No ancestor inside the panel is focusable or takes a widget role.
      for (let el = link.parentElement; el && el !== panel(); el = el.parentElement) {
        expect(el).not.toHaveAttribute("tabindex");
        expect(el).not.toHaveAttribute("role");
        expect(el.tagName).not.toMatch(/^(BUTTON|A|TEXTAREA|INPUT)$/);
      }
    }
    // Edit notes sits beside the text, not around it.
    expect(links.some((link) => button("Edit notes").contains(link))).toBe(false);
  });

  it("is reached link by link on Tab, the notes staying as they read", async () => {
    const { user } = renderRow({ notes: "see [map](https://example.com/map)\nand [gate](https://example.com/gate)" });
    await user.click(button("Details: Notes"));
    button(/^Details:/).focus();

    for (const name of ["Open notes", "Priority and focus", "Move to another day or list", "Delete todo"]) {
      await user.tab();
      expect(button(name)).toHaveFocus();
    }
    for (const name of ["map", "gate"]) {
      await user.tab();
      expect(screen.getByRole("link", { name })).toHaveFocus();
      expect(screen.queryByRole("textbox", { name: "Notes" })).not.toBeInTheDocument();
    }
    await user.tab();
    expect(button("Edit notes")).toHaveFocus();
    // And back again.
    await user.tab({ shift: true });
    expect(screen.getByRole("link", { name: "gate" })).toHaveFocus();
  });

  it("follows a pressed link without starting an edit", async () => {
    const { user } = renderRow({ notes: "see [map](https://example.com/map)" });
    await user.click(button("Details: Notes"));

    const link = screen.getByRole("link", { name: "map" });
    expect(link).toHaveAttribute("target", "_blank");
    // Nothing in the notes holds the press back: the browser opens the link.
    expect(fireEvent.mouseDown(link)).toBe(true);
    expect(fireEvent.click(link)).toBe(true);
    expect(screen.queryByRole("textbox", { name: "Notes" })).not.toBeInTheDocument();
    expect(link).toBeInTheDocument();
  });

  it("starts an edit from Edit notes by keyboard, and a keyed save hands focus back to it", async () => {
    const { user } = renderRow({ notes: "see [map](https://example.com/map)" });
    await user.click(button("Details: Notes"));

    button("Edit notes").focus();
    await user.keyboard("{Enter}");
    const notes = field("Notes");
    expect(notes.tagName).toBe("TEXTAREA");
    expect(notes).toHaveFocus();
    expect(screen.queryByRole("button", { name: "Edit notes" })).not.toBeInTheDocument();

    await user.type(notes, " today{Control>}{Enter}{/Control}");
    expect(patches).toEqual([{ notes: "see [map](https://example.com/map) today" }]);
    await waitFor(() => expect(button("Edit notes")).toHaveFocus());
    expect(screen.getByRole("link", { name: "map" })).toBeInTheDocument();
  });

  it("starts an edit from a press on the text, and leaving saves and reads again", async () => {
    const { user } = renderRow({ notes: "Gate 4, see [map](https://example.com/map)" });
    await user.click(button("Details: Notes"));

    await user.click(screen.getByText(/Gate 4/));
    expect(field("Notes")).toHaveFocus();
    await user.type(field("Notes"), "!");
    await user.tab();

    expect(patches).toEqual([{ notes: "Gate 4, see [map](https://example.com/map)!" }]);
    await waitFor(() => expect(screen.getByRole("link", { name: "map" })).toBeInTheDocument());
    expect(screen.queryByRole("textbox", { name: "Notes" })).not.toBeInTheDocument();
    // Tab carried on past the notes to the checklist.
    expect(field("Add subtask")).toHaveFocus();
  });

  it("leaves the text alone when a drag selects some of it", async () => {
    const { user } = renderRow({ notes: "Gate 4" });
    await user.click(button("Details: Notes"));

    const text = screen.getByText("Gate 4");
    const selection = vi.spyOn(window, "getSelection").mockReturnValue({ isCollapsed: false } as Selection);
    try {
      fireEvent.click(text);
      expect(screen.queryByRole("textbox", { name: "Notes" })).not.toBeInTheDocument();
    } finally {
      selection.mockRestore();
    }
  });

  it("discards an edit and closes on Escape", async () => {
    const { user } = renderRow({ notes: "Gate 4" });
    await user.click(button("Details: Notes"));
    await user.click(button("Edit notes"));

    await user.type(field("Notes"), " — changed");
    await user.keyboard("{Escape}");
    expect(panel()).not.toBeInTheDocument();
    expect(patches).toEqual([]);
  });

  it("clears the notes when emptied", async () => {
    const { user } = renderRow({ notes: "Gate 4", checklist: [item("a")] });
    await user.click(button(/^Details:/));
    await user.click(button("Edit notes"));

    await user.clear(field("Notes"));
    await user.tab();
    expect(patches).toEqual([{ notes: "" }]);
    await waitFor(() => expect(cached().notes).toBeUndefined());
  });

  it(`caps notes at ${NOTES_MAX_LENGTH} characters, counting as the cap nears`, async () => {
    const { user } = renderRow();
    await user.click(button("Add details"));
    await user.click(button("Add note"));
    const notes = field("Notes");

    expect(notes).toHaveAttribute("maxLength", String(NOTES_MAX_LENGTH));
    fireEvent.change(notes, { target: { value: "x".repeat(4499) } });
    expect(screen.queryByText(/\/ 5,000/)).not.toBeInTheDocument();
    fireEvent.change(notes, { target: { value: "x".repeat(4500) } });
    const counter = screen.getByText("4,500 / 5,000");
    expect(notes).toHaveAttribute("aria-describedby", counter.id);
    expect(notes).not.toHaveAttribute("aria-invalid");

    // Typing past the cap adds nothing.
    fireEvent.change(notes, { target: { value: "x".repeat(NOTES_MAX_LENGTH) } });
    await user.type(notes, "y");
    expect(notes).toHaveValue("x".repeat(NOTES_MAX_LENGTH));
  });

  it("keeps an overlong edit in the field, marked, rather than dropping it", async () => {
    const { user } = renderRow({ notes: "Gate 4" });
    await user.click(button("Details: Notes"));
    await user.click(button("Edit notes"));

    const long = "x".repeat(NOTES_MAX_LENGTH + 1);
    fireEvent.change(field("Notes"), { target: { value: long } });
    await user.tab();

    expect(patches).toEqual([]);
    const notes = field("Notes");
    expect(notes.tagName).toBe("TEXTAREA");
    expect(notes).toHaveValue(long);
    expect(notes).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText("Too long: 5,001 / 5,000")).toHaveClass("text-red-400");
    expect(cached().notes).toBe("Gate 4");

    // Trimmed back within the cap, it saves.
    await user.click(notes);
    await user.keyboard("{Backspace}");
    await user.tab();
    expect(patches).toEqual([{ notes: "x".repeat(NOTES_MAX_LENGTH) }]);
  });
});

describe("the checklist", () => {
  it("adds a subtask on Enter, staying in the field for the next", async () => {
    const { user } = renderRow();
    await user.click(button("Add details"));

    await user.type(field("Add subtask"), "  Passport  {Enter}");
    expect(patches).toHaveLength(1);
    expect(patches[0].checklist).toEqual([{ id: expect.any(String), text: "Passport", done: false }]);
    expect(field("Add subtask")).toHaveValue("");
    expect(field("Add subtask")).toHaveFocus();
    expect(await screen.findByRole("checkbox", { name: "Passport" })).not.toBeChecked();
    expect(button("Details: 0 of 1 subtask done")).toHaveTextContent("0/1");
  });

  it("submits the draft from the plus button and returns to the input", async () => {
    const { user } = renderRow();
    await user.click(button("Add details"));
    await user.type(field("Add subtask"), "Charger");
    await user.click(button("Save subtask"));
    expect(await screen.findByRole("checkbox", { name: "Charger" })).not.toBeChecked();
    expect(field("Add subtask")).toHaveFocus();
  });

  it("adds nothing blank", async () => {
    const { user } = renderRow();
    await user.click(button("Add details"));
    await user.type(field("Add subtask"), "   {Enter}");
    expect(patches).toEqual([]);
  });

  it("ticks and unticks a subtask, updating the row's count", async () => {
    const { user } = renderRow({ checklist: [item("a"), item("b")] });
    await user.click(button(/^Details:/));

    await user.click(checkbox("Item a"));
    expect(patches).toEqual([{ checklist: [item("a", true), item("b")] }]);
    await waitFor(() => expect(checkbox("Item a")).toBeChecked());
    expect(button("Details: 1 of 2 subtasks done")).toHaveTextContent("1/2");
    expect(classesOf(field("Subtask 1"))).toContain("line-through");

    checkbox("Item a").focus();
    await user.keyboard(" ");
    await waitFor(() => expect(checkbox("Item a")).not.toBeChecked());
  });

  it("saves a renamed subtask and opens a sibling immediately below it", async () => {
    const { user } = renderRow({ checklist: [item("a"), item("b")] });
    await user.click(button(/^Details:/));

    await user.clear(field("Subtask 1"));
    await user.type(field("Subtask 1"), "Passport{Enter}");
    expect(field("Add subtask").closest("li")?.nextSibling).toContainElement(field("Subtask 2"));
    expect(patches).toEqual([{ checklist: [item("a", false, "Passport"), item("b")] }]);
    expect(field("Add subtask")).toHaveFocus();
    expect(patches).toHaveLength(1);
  });

  it("puts back a subtask's text when left blank, saving nothing", async () => {
    const { user } = renderRow({ checklist: [item("a"), item("b")] });
    await user.click(button(/^Details:/));

    await user.clear(field("Subtask 2"));
    await user.click(field("Add subtask"));
    expect(field("Subtask 2")).toHaveValue("Item b");
    expect(patches).toEqual([]);
  });

  it("removes an emptied subtask on Backspace, focusing the one before", async () => {
    const { user } = renderRow({ checklist: [item("a"), item("b")] });
    await user.click(button(/^Details:/));

    await user.clear(field("Subtask 2"));
    await user.keyboard("{Backspace}");
    expect(patches).toEqual([{ checklist: [item("a")] }]);
    expect(field("Subtask 1")).toHaveFocus();
    await waitFor(() => expect(screen.queryByRole("textbox", { name: "Subtask 2" })).not.toBeInTheDocument());
  });

  it("moves a subtask with Alt+↑/↓, keeping focus and its unsaved text with it", async () => {
    const { user } = renderRow({ checklist: [item("a"), item("b"), item("c")] });
    await user.click(button(/^Details:/));

    await user.click(field("Subtask 1"));
    await user.type(field("Subtask 1"), "!");
    await user.keyboard("{Alt>}{ArrowDown}{/Alt}");
    expect(patches).toEqual([{ checklist: [item("b"), item("a"), item("c")] }]);
    await waitFor(() => expect(field("Subtask 2")).toHaveValue("Item a!"));
    expect(field("Subtask 2")).toHaveFocus();

    // Not past either end.
    await user.keyboard("{Alt>}{ArrowDown}{/Alt}{Alt>}{ArrowDown}{/Alt}");
    await waitFor(() => expect(field("Subtask 3")).toHaveValue("Item a!"));
    expect(patches).toHaveLength(2);

    await user.tab();
    await waitFor(() => expect(patches).toHaveLength(3));
    expect(patches[2]).toEqual({ checklist: [item("b"), item("c"), item("a", false, "Item a!")] });
  });

  it("moves and deletes inline, focus landing on a neighbour", async () => {
    const { user } = renderRow({ checklist: [item("a"), item("b"), item("c")] });
    await user.click(button(/^Details:/));
    expect(screen.queryByRole("button", { name: /Subtask options/ })).not.toBeInTheDocument();
    expect(button("Move subtask 1 up")).toBeDisabled();
    await user.click(button("Move subtask 1 down"));
    expect(patches).toEqual([{ checklist: [item("b"), item("a"), item("c")] }]);
    expect(button("Move subtask 3 down")).toBeDisabled();
    await user.click(button("Delete subtask 3"));
    expect(patches[1]).toEqual({ checklist: [item("b"), item("a")] });
    await waitFor(() => expect(field("Subtask 2")).toHaveFocus());
    expect(field("Subtask 2")).toHaveValue("Item a");
  });

  it("focuses Add subtask once the last subtask is deleted", async () => {
    const { user } = renderRow({ checklist: [item("a")] });
    await user.click(button(/^Details:/));

    await user.click(button("Delete subtask 1"));
    await waitFor(() => expect(field("Add subtask")).toHaveFocus());
    expect(patches).toEqual([{ checklist: [] }]);
    // The panel stays open, though the row now shows no details.
    expect(panel()).toBeInTheDocument();
    expect(button("Add details")).toHaveAttribute("aria-expanded", "true");
  });

  it("discards a retext and closes on Escape", async () => {
    const { user } = renderRow({ checklist: [item("a")] });
    await user.click(button(/^Details:/));

    await user.type(field("Subtask 1"), "?");
    await user.keyboard("{Escape}");
    expect(panel()).not.toBeInTheDocument();
    expect(patches).toEqual([]);
  });

  it("turns a pasted line break into a space", async () => {
    const { user } = renderRow({ checklist: [item("a")] });
    await user.click(button(/^Details:/));

    fireEvent.change(field("Subtask 1"), { target: { value: "Item\na" } });
    expect(field("Subtask 1")).toHaveValue("Item a");
    await user.click(field("Add subtask"));
    expect(patches).toEqual([]);
  });

  it(`caps a subtask at ${CHECKLIST_ITEM_MAX_LENGTH} characters, counting as the cap nears`, async () => {
    const { user } = renderRow({ checklist: [item("a")] });
    await user.click(button(/^Details:/));

    expect(field("Add subtask")).toHaveAttribute("maxLength", String(CHECKLIST_ITEM_MAX_LENGTH));
    expect(field("Subtask 1")).toHaveAttribute("maxLength", String(CHECKLIST_ITEM_MAX_LENGTH));

    fireEvent.change(field("Add subtask"), { target: { value: "x".repeat(179) } });
    expect(screen.queryByText(/\/ 200/)).not.toBeInTheDocument();
    fireEvent.change(field("Add subtask"), { target: { value: "x".repeat(CHECKLIST_ITEM_MAX_LENGTH) } });
    expect(field("Add subtask")).toHaveAttribute("aria-describedby", screen.getByText("200 / 200").id);
    await user.type(field("Add subtask"), "y{Enter}");
    expect(patches[0].checklist![1].text).toBe("x".repeat(CHECKLIST_ITEM_MAX_LENGTH));
  });

  it("keeps an overlong retext in the field, marked, rather than dropping it", async () => {
    const { user } = renderRow({ checklist: [item("a")] });
    await user.click(button(/^Details:/));
    await user.click(field("Subtask 1"));

    fireEvent.change(field("Subtask 1"), { target: { value: "x".repeat(CHECKLIST_ITEM_MAX_LENGTH + 1) } });
    await user.click(field("Add subtask"));
    expect(patches).toEqual([]);
    expect(field("Subtask 1")).toHaveValue("x".repeat(CHECKLIST_ITEM_MAX_LENGTH + 1));
    expect(field("Subtask 1")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText("Too long: 201 / 200")).toBeInTheDocument();
  });

  it(`stops adding at ${CHECKLIST_MAX_ITEMS} subtasks, saying why`, async () => {
    const full = Array.from({ length: CHECKLIST_MAX_ITEMS }, (_, i) => item(`i${i}`));
    const { user } = renderRow({ checklist: full });
    await user.click(button(/^Details:/));

    expect(screen.queryByRole("textbox", { name: "Add subtask" })).not.toBeInTheDocument();
    expect(screen.getByText(`Checklist full: ${CHECKLIST_MAX_ITEMS} subtasks`)).toBeInTheDocument();

    await user.click(button("Delete subtask 1"));
    expect(await screen.findByRole("textbox", { name: "Add subtask" })).toBeInTheDocument();
  });

  it("saves and lets go of the last subtask on Enter when the checklist is full", async () => {
    const full = Array.from({ length: CHECKLIST_MAX_ITEMS }, (_, i) => item(`i${i}`));
    const { user } = renderRow({ checklist: full });
    await user.click(button(/^Details:/));
    const last = field(`Subtask ${CHECKLIST_MAX_ITEMS}`);

    await user.click(last);
    await user.type(last, "!{Enter}");
    // With nowhere to go, Enter leaves the field, which saves it.
    expect(last).not.toHaveFocus();
    expect(patches).toHaveLength(1);
    expect(patches[0].checklist!.at(-1)).toEqual(item(`i${CHECKLIST_MAX_ITEMS - 1}`, false, `Item i${CHECKLIST_MAX_ITEMS - 1}!`));

    // A later delete lands focus on its neighbour; the add field that then
    // returns doesn't take it.
    await user.click(button("Delete subtask 1"));
    expect(await screen.findByRole("textbox", { name: "Add subtask" })).toBeInTheDocument();
    await waitFor(() => expect(field("Subtask 1")).toHaveFocus());
    expect(field("Subtask 1")).toHaveValue("Item i1");
    await act(async () => {});
    expect(field("Add subtask")).not.toHaveFocus();
  });
});

describe("dragging never starts from the details", () => {
  it.each([
    ["onMouseDown", fireEvent.mouseDown],
    ["onTouchStart", fireEvent.touchStart],
    ["onKeyDown", (el: Element) => fireEvent.keyDown(el, { key: " " })],
  ] as const)("keeps %s inside the count, Add details and every part of the panel", async (handler, fire) => {
    const reached = vi.fn();
    const { user } = renderRow({ notes: "Gate 4", checklist: [item("a")] }, { handlers: { [handler]: reached } });

    fire(button(/^Details:/));
    await act(async () => button(/^Details:/).click());
    const parts = [
      panel()!,
      screen.getByText("Gate 4"),
      button("Edit notes"),
      checkbox("Item a"),
      field("Subtask 1"),
      button("Delete subtask 1"),
      field("Add subtask"),
    ];
    for (const part of parts) fire(part);
    expect(reached).not.toHaveBeenCalled();

    await user.click(button("Delete subtask 1"));
    expect(reached).not.toHaveBeenCalled();
  });

  it("keeps presses on a plain row's Add details", () => {
    const reached = vi.fn();
    renderRow({}, { handlers: { onMouseDown: reached, onTouchStart: reached, onKeyDown: reached } });

    fireEvent.mouseDown(button("Add details"));
    fireEvent.touchStart(button("Add details"));
    fireEvent.keyDown(button("Add details"), { key: " " });
    expect(reached).not.toHaveBeenCalled();
  });
});

it("inserts a sibling after the current item and saves the next draft on blur", async () => {
  const {user} = renderRow({checklist:[item("a"),item("b")]});
  await user.click(button(/^Details:/));
  await user.click(field("Subtask 1"));
  await user.keyboard("{Enter}Passport{Enter}Tickets");
  await user.click(button("Mark complete"));
  await waitFor(() => expect(cached().checklist?.map(i=>i.text)).toEqual(["Item a","Passport","Tickets","Item b"]));
});

it("keeps the notes button on the parent, with an empty notes field above the subtasks", async () => {
  const { user } = renderRow();
  await user.click(button("Add details"));
  expect(panel()).not.toContainElement(button("Add note"));
  expect(field("Notes")).toBeVisible();
  await user.click(button("Add note"));
  expect(field("Notes")).toHaveFocus();
  await user.click(field("Add subtask"));
  expect(field("Notes")).toBeVisible();
  await user.click(document.body);
  expect(panel()).not.toBeInTheDocument();
});

it("tabs from the title through notes to Add subtask and back without changing nesting", async () => {
  const { user } = renderRow({ notes: "Gate 4", checklist: [item("a")] });
  await user.click(screen.getByText("Pack for the trip"));
  expect(panel()).toBeNull();
  await user.tab();
  expect(field("Notes")).toHaveFocus();
  expect(field("Notes")).toHaveValue("Gate 4");
  await user.tab();
  expect(field("Add subtask")).toHaveFocus();
  await user.tab({ shift: true });
  expect(field("Notes")).toHaveFocus();
  await user.tab({ shift: true });
  expect(field("Edit task")).toHaveFocus();
  expect(patches).toEqual([]);
});

it("keeps saved rows usable after clicking away, then collapses with the chevron", async () => {
  const { user } = renderRow({ notes: "Gate 4", checklist: [item("a")] });
  await user.click(button(/^Details:/));
  await user.type(field("Add subtask"), "Camera");
  await user.click(document.body);
  await waitFor(() => expect(field("Subtask 2")).toHaveValue("Camera"));
  expect(screen.queryByText("Gate 4")).toBeNull();
  expect(screen.queryByPlaceholderText("Add subtask")).toBeNull();
  expect(button("Open notes")).toBeVisible();
  await user.click(checkbox("Camera"));
  await waitFor(() => expect(checkbox("Camera")).toBeChecked());
  await user.click(field("Subtask 1"));
  await user.keyboard("{Enter}");
  expect(field("Add subtask")).toHaveFocus();
  await user.click(button(/^Details:/));
  expect(panel()).toBeNull();
});
