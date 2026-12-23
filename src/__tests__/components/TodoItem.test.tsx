import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TodoItem } from "@/components/TodoItem";
import type { Todo } from "@/lib/types";

const baseTodo: Todo = {
  id: "t1",
  text: "Buy groceries",
  completed: false,
  createdAt: "2025-01-01T00:00:00Z",
  updatedAt: "2025-01-01T00:00:00Z",
};

describe("TodoItem", () => {
  it("clears a checked priority and switches to a different level without changing focus", async () => {
    const user = userEvent.setup();
    const onUpdate = vi.fn();
    render(<TodoItem todo={{ ...baseTodo, priority: 3, focused: true }} onUpdate={onUpdate} onDelete={vi.fn()} />);
    const trigger = screen.getByRole("button", { name: /Priority and focus/ });
    await user.click(trigger);
    await user.click(screen.getByRole("button", { name: /Medium/, pressed: true }));
    expect(onUpdate).toHaveBeenLastCalledWith("t1", { priority: null });
    await user.click(trigger);
    await user.click(screen.getByRole("button", { name: /High/, pressed: false }));
    expect(onUpdate).toHaveBeenLastCalledWith("t1", { priority: 2 });
  });

  it("renders todo text", () => {
    render(<TodoItem todo={baseTodo} onUpdate={vi.fn()} onDelete={vi.fn()} />);
    expect(screen.getByText("Buy groceries")).toBeInTheDocument();
  });

  it("renders completed todo with line-through styling", () => {
    const completedTodo = { ...baseTodo, completed: true };
    render(<TodoItem todo={completedTodo} onUpdate={vi.fn()} onDelete={vi.fn()} />);
    const textEl = screen.getByText("Buy groceries");
    expect(textEl.className).toContain("line-through");
  });

  it("renders header syntax as styled label", () => {
    const headerTodo = { ...baseTodo, text: "# Section Title" };
    render(<TodoItem todo={headerTodo} onUpdate={vi.fn()} onDelete={vi.fn()} />);
    expect(screen.getByText("Section Title")).toBeInTheDocument();
  });

  it("calls onUpdate with completed toggle on checkbox click", async () => {
    const onUpdate = vi.fn();
    render(<TodoItem todo={baseTodo} onUpdate={onUpdate} onDelete={vi.fn()} />);
    const checkbox = screen.getByRole("button", { name: "Mark complete" });
    await userEvent.click(checkbox);
    expect(onUpdate).toHaveBeenCalledWith("t1", { completed: true });
  });

  it("calls onUpdate to uncomplete a completed todo", async () => {
    const onUpdate = vi.fn();
    const completedTodo = { ...baseTodo, completed: true };
    render(<TodoItem todo={completedTodo} onUpdate={onUpdate} onDelete={vi.fn()} />);
    const checkbox = screen.getByRole("button", { name: "Mark incomplete" });
    await userEvent.click(checkbox);
    expect(onUpdate).toHaveBeenCalledWith("t1", { completed: false });
  });

  it("enters edit mode on click and saves on Enter", async () => {
    const onUpdate = vi.fn();
    render(<TodoItem todo={baseTodo} onUpdate={onUpdate} onDelete={vi.fn()} />);
    await userEvent.click(screen.getByText("Buy groceries"));

    const input = screen.getByRole("textbox");
    expect(input).toHaveValue("Buy groceries");

    await userEvent.clear(input);
    await userEvent.type(input, "Buy milk{Enter}");
    expect(onUpdate).toHaveBeenCalledWith("t1", { text: "Buy milk" });
  });

  it("cancels edit on Escape", async () => {
    const onUpdate = vi.fn();
    render(<TodoItem todo={baseTodo} onUpdate={onUpdate} onDelete={vi.fn()} />);
    await userEvent.click(screen.getByText("Buy groceries"));

    const input = screen.getByRole("textbox");
    await userEvent.clear(input);
    await userEvent.type(input, "Changed{Escape}");

    expect(onUpdate).not.toHaveBeenCalled();
    expect(screen.getByText("Buy groceries")).toBeInTheDocument();
  });

  it("shows delete confirmation and deletes on confirm", async () => {
    const onDelete = vi.fn();
    render(<TodoItem todo={baseTodo} onUpdate={vi.fn()} onDelete={onDelete} />);

    const deleteBtn = screen.getByRole("button", { name: "Delete todo" });
    await userEvent.click(deleteBtn);

    // Should show confirm button
    const confirmBtn = screen.getByRole("button", { name: "Confirm delete" });
    await userEvent.click(confirmBtn);

    expect(onDelete).toHaveBeenCalledWith("t1");
  });

  it("can cancel delete with undo button", async () => {
    const onDelete = vi.fn();
    render(<TodoItem todo={baseTodo} onUpdate={vi.fn()} onDelete={onDelete} />);

    const deleteBtn = screen.getByRole("button", { name: "Delete todo" });
    await userEvent.click(deleteBtn);

    const cancelBtn = screen.getByRole("button", { name: "Cancel delete" });
    await userEvent.click(cancelBtn);

    expect(onDelete).not.toHaveBeenCalled();
    // Delete button should be back
    expect(screen.getByRole("button", { name: "Delete todo" })).toBeInTheDocument();
  });

  it("does not save if edited text is empty", async () => {
    const onUpdate = vi.fn();
    render(<TodoItem todo={baseTodo} onUpdate={onUpdate} onDelete={vi.fn()} />);
    await userEvent.click(screen.getByText("Buy groceries"));

    const input = screen.getByRole("textbox");
    await userEvent.clear(input);
    await userEvent.type(input, "{Enter}");

    // Should not call onUpdate with empty text
    expect(onUpdate).not.toHaveBeenCalledWith("t1", { text: "" });
  });

  it("does not save if text is unchanged", async () => {
    const onUpdate = vi.fn();
    render(<TodoItem todo={baseTodo} onUpdate={onUpdate} onDelete={vi.fn()} />);
    await userEvent.click(screen.getByText("Buy groceries"));

    const input = screen.getByRole("textbox");
    // Just press Enter without changing
    await userEvent.type(input, "{Enter}");

    expect(onUpdate).not.toHaveBeenCalled();
  });

  it("renders markdown formatting in text", () => {
    const mdTodo = { ...baseTodo, text: "**bold** and *italic*" };
    render(<TodoItem todo={mdTodo} onUpdate={vi.fn()} onDelete={vi.fn()} />);
    expect(screen.getByText("bold").tagName).toBe("STRONG");
    expect(screen.getByText("italic").tagName).toBe("EM");
  });

  it("auto-dismisses delete confirmation after timeout", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<TodoItem todo={baseTodo} onUpdate={vi.fn()} onDelete={vi.fn()} />);

    const deleteBtn = screen.getByRole("button", { name: "Delete todo" });
    await user.click(deleteBtn);

    expect(screen.getByRole("button", { name: "Confirm delete" })).toBeInTheDocument();

    await act(() => {
      vi.advanceTimersByTime(2500);
    });

    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Confirm delete" })).not.toBeInTheDocument();
    });
    expect(screen.getByRole("button", { name: "Delete todo" })).toBeInTheDocument();

    vi.useRealTimers();
  });
});

describe("priority and focus", () => {
  it.each([
    ["focused", /Focus now.*!now/],
    ["next", /Up next.*!next/],
  ] as const)("keeps the %s choice in place and toggles it independently of priority", async (pin, name) => {
    const user = userEvent.setup();
    const onUpdate = vi.fn();
    const todo = { ...baseTodo, priority: 2 as const };
    const item = (active: boolean) => (
      <TodoItem todo={{ ...todo, [pin]: active }} onUpdate={onUpdate} onDelete={vi.fn()} />
    );
    const { rerender } = render(item(false));
    for (const active of [false, true]) {
      rerender(item(active));
      await user.click(screen.getByRole("button", { name: /Priority and focus/ }));
      expect(screen.getByRole("button", { name: /High/, pressed: true })).toBeVisible();
      await user.click(screen.getByRole("button", { name, pressed: active }));
      expect(onUpdate).toHaveBeenLastCalledWith("t1", { [pin]: !active });
    }
  });

  it("edits a clean title and changes only the requested state", async () => {
    const onUpdate = vi.fn();
    render(<TodoItem todo={{...baseTodo, priority: 1, focused: true}} onUpdate={onUpdate} onDelete={vi.fn()} />);
    await userEvent.click(screen.getByText("Buy groceries"));
    const input = screen.getByRole("textbox");
    expect(input).toHaveValue("Buy groceries");
    await userEvent.clear(input);
    await userEvent.type(input, "Buy !2 groceries{Enter}");
    expect(onUpdate).toHaveBeenCalledWith("t1", {priority:2});
  });

  it("offers state choices with their shortcuts", async () => {
    const onUpdate = vi.fn();
    render(<TodoItem todo={baseTodo} onUpdate={onUpdate} onDelete={vi.fn()} />);
    const trigger = screen.getByRole("button", { name: /priority and focus/i });
    await userEvent.click(trigger);
    expect(screen.getByText("!now")).toBeVisible();
    expect(screen.getByText("!next")).toBeVisible();
    await userEvent.click(screen.getByRole("button", {name:/Urgent/}));
    expect(onUpdate).toHaveBeenCalledWith("t1", {priority:1});
    await userEvent.click(trigger);
    await userEvent.click(screen.getByRole("button", {name:/Focus now/}));
    expect(onUpdate).toHaveBeenLastCalledWith("t1", {focused:true});
  });

  it("shows shortcut choices on ! while editing", async () => {
    render(<TodoItem todo={baseTodo} onUpdate={vi.fn()} onDelete={vi.fn()} />);
    await userEvent.click(screen.getByText("Buy groceries"));
    await userEvent.keyboard("{End} !");
    expect(await screen.findByText("High")).toBeVisible();
    expect(screen.getByRole("option", {name:/Personal enrichment.*!fun/})).toBeVisible();
    expect(screen.getByText("!now")).toBeVisible();
    expect(screen.getByText("!next")).toBeVisible();
  });
});

it("lets keyboard users confirm or escape deletion without starting a drag", async () => {
  const drag = vi.fn();
  render(<div onKeyDown={drag}><TodoItem todo={baseTodo} onUpdate={vi.fn()} onDelete={vi.fn()} /></div>);
  const remove = () => screen.getByRole("button", {name:"Delete todo"});
  expect(remove().tabIndex).toBe(0);
  remove().focus();
  await userEvent.keyboard("{Enter}");
  expect(screen.getByRole("button", {name:"Confirm delete"})).toHaveFocus();
  await userEvent.keyboard("{Escape}");
  expect(remove()).toHaveFocus();
  expect(drag).not.toHaveBeenCalled();
});

it.each(["day:2026-12-17", "list:tab:chores"])("hides completed priority in %s and keeps the editor clean", async source => {
  const user = userEvent.setup();
  const { container } = render(<QueryClientProvider client={new QueryClient()}>
    <TodoItem source={source}
    todo={{ ...baseTodo, completed: true, priority: 2 }} onUpdate={vi.fn()} onDelete={vi.fn()} />
  </QueryClientProvider>);
  expect(container.querySelector("[data-priority]")).toBeNull();
  expect(container.querySelector(".rule-priority")).toBeNull();
  await user.click(screen.getByText(baseTodo.text));
  expect(screen.getByLabelText("Edit task")).toHaveValue("Buy groceries");
});

it("keeps time in the rule, with a clean title", async () => {
  const user = userEvent.setup();
  const onUpdate = vi.fn();
  render(<TodoItem todo={{...baseTodo, time:"19:00"}} onUpdate={onUpdate} onDelete={vi.fn()} />);
  const schedule = screen.getByRole("button", {name:"7 PM"});
  expect(schedule.closest(".task-indicators")).toBeTruthy();
  await user.click(schedule);
  await user.click(screen.getByRole("button",{name:"Remove time"}));
  expect(onUpdate).toHaveBeenCalledWith("t1",{time:null});
  await user.click(screen.getByText(baseTodo.text));
  await user.keyboard("{End} @16:00{Enter}");
  expect(onUpdate).toHaveBeenLastCalledWith("t1",{time:"16:00"});
});

it("shows the Sunset star and allows clearing personal enrichment independently", async () => {
  const onUpdate = vi.fn();
  const {container} = render(<TodoItem todo={{...baseTodo, priority:"fun", focused:true}} onUpdate={onUpdate} onDelete={vi.fn()} />);
  const trigger = screen.getByRole("button", {name:/Priority and focus, personal enrichment, focused/i});
  expect(container.querySelector('[data-priority="fun"] .rule-priority svg')).toBeVisible();
  await userEvent.click(trigger);
  await userEvent.click(screen.getByRole("button", {name:/Personal enrichment/, pressed:true}));
  expect(onUpdate).toHaveBeenCalledWith("t1", {priority:null});
});

it("keeps the priority rule on a coral row and lets the picker release next", async () => {
  const onUpdate = vi.fn();
  const {container} = render(<TodoItem todo={{...baseTodo, next:true, priority:2}} onUpdate={onUpdate} onDelete={vi.fn()} />);
  expect(container.querySelector('[data-next="true"][data-priority="2"] .next-task')).toBeVisible();
  await userEvent.click(screen.getByRole("button",{name:/Priority and focus, priority 2, up next/}));
  await userEvent.click(screen.getByRole("button",{name:/!next/, pressed:true}));
  expect(onUpdate).toHaveBeenCalledWith("t1",{next:false});
});
