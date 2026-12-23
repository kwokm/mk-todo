import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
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
  it("renders markdown, headers, and toggles completion", async () => {
    const onUpdate = vi.fn();
    const { rerender } = render(
      <TodoItem todo={{ ...baseTodo, text: "**bold** and *italic*" }} onUpdate={onUpdate} onDelete={vi.fn()} />
    );
    expect(screen.getByText("bold").tagName).toBe("STRONG");
    expect(screen.getByText("italic").tagName).toBe("EM");

    await userEvent.click(screen.getByRole("button", { name: "Mark complete" }));
    expect(onUpdate).toHaveBeenCalledWith("t1", { completed: true });

    rerender(<TodoItem todo={{ ...baseTodo, text: "# Section" }} onUpdate={onUpdate} onDelete={vi.fn()} />);
    expect(screen.getByText("Section")).toBeInTheDocument();
  });

  it("edits text on Enter, ignores unchanged/blank edits, and cancels on Escape", async () => {
    const onUpdate = vi.fn();
    render(<TodoItem todo={baseTodo} onUpdate={onUpdate} onDelete={vi.fn()} />);

    await userEvent.click(screen.getByText("Buy groceries"));
    const input = screen.getByRole("textbox");
    await userEvent.type(input, "{Enter}");
    expect(onUpdate).not.toHaveBeenCalled();

    await userEvent.click(screen.getByText("Buy groceries"));
    await userEvent.clear(screen.getByRole("textbox"));
    await userEvent.type(screen.getByRole("textbox"), "Changed{Escape}");
    expect(onUpdate).not.toHaveBeenCalled();

    await userEvent.click(screen.getByText("Buy groceries"));
    await userEvent.clear(screen.getByRole("textbox"));
    await userEvent.type(screen.getByRole("textbox"), "Buy milk{Enter}");
    expect(onUpdate).toHaveBeenCalledWith("t1", { text: "Buy milk" });
  });

  it("confirms and cancels deletion via mouse or keyboard without bubbling drag events", async () => {
    const onDelete = vi.fn();
    const drag = vi.fn();
    render(
      <div onKeyDown={drag}>
        <TodoItem todo={baseTodo} onUpdate={vi.fn()} onDelete={onDelete} />
      </div>
    );

    const remove = () => screen.getByRole("button", { name: "Delete todo" });
    remove().focus();
    await userEvent.keyboard("{Enter}");
    expect(screen.getByRole("button", { name: "Confirm delete" })).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    expect(remove()).toHaveFocus();
    expect(drag).not.toHaveBeenCalled();
    expect(onDelete).not.toHaveBeenCalled();

    await userEvent.click(remove());
    await userEvent.click(screen.getByRole("button", { name: "Confirm delete" }));
    expect(onDelete).toHaveBeenCalledWith("t1");
  });

  it("toggles priorities, !fun, !now, and !next independently in the picker", async () => {
    const user = userEvent.setup();
    const onUpdate = vi.fn();
    const { rerender } = render(
      <TodoItem todo={{ ...baseTodo, priority: 3, focused: true }} onUpdate={onUpdate} onDelete={vi.fn()} />
    );

    await user.click(screen.getByRole("button", { name: /Priority and focus/ }));
    await user.click(screen.getByRole("button", { name: /Medium/, pressed: true }));
    expect(onUpdate).toHaveBeenLastCalledWith("t1", { priority: null });

    await user.click(screen.getByRole("button", { name: /Priority and focus/ }));
    await user.click(screen.getByRole("button", { name: /Focus now.*!now/, pressed: true }));
    expect(onUpdate).toHaveBeenLastCalledWith("t1", { focused: false });

    rerender(<TodoItem todo={{ ...baseTodo, next: true, priority: "fun" }} onUpdate={onUpdate} onDelete={vi.fn()} />);
    await user.click(screen.getByRole("button", { name: /Priority and focus/ }));
    await user.click(screen.getByRole("button", { name: /Up next.*!next/, pressed: true }));
    expect(onUpdate).toHaveBeenLastCalledWith("t1", { next: false });
  });

  it("edits a clean title with inline ! and @ shortcuts and clears time", async () => {
    const user = userEvent.setup();
    const onUpdate = vi.fn();
    render(<TodoItem todo={{ ...baseTodo, priority: 1, focused: true, time: "19:00" }} onUpdate={onUpdate} onDelete={vi.fn()} />);

    await user.click(screen.getByRole("button", { name: "7 PM" }));
    await user.click(screen.getByRole("button", { name: "Remove time" }));
    expect(onUpdate).toHaveBeenLastCalledWith("t1", { time: null });

    await user.click(screen.getByText("Buy groceries"));
    const input = screen.getByRole("textbox");
    expect(input).toHaveValue("Buy groceries");
    await user.keyboard("{End} !");
    expect(await screen.findByRole("option", { name: /Personal enrichment.*!fun/ })).toBeVisible();
    await user.keyboard("2 @16:00{Enter}");
    expect(onUpdate).toHaveBeenLastCalledWith("t1", { priority: 2, time: "16:00" });
  });

  it("hides completed priority indicators while keeping the editor clean", async () => {
    const user = userEvent.setup();
    const { container } = render(
      <QueryClientProvider client={new QueryClient()}>
        <TodoItem source="list:tab:chores" todo={{ ...baseTodo, completed: true, priority: 2 }} onUpdate={vi.fn()} onDelete={vi.fn()} />
      </QueryClientProvider>
    );
    expect(container.querySelector("[data-priority]")).toBeNull();
    expect(container.querySelector(".rule-priority")).toBeNull();
    await user.click(screen.getByText(baseTodo.text));
    expect(screen.getByLabelText("Edit task")).toHaveValue("Buy groceries");
  });
});
