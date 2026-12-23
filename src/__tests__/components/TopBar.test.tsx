import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TopBar } from "@/components/TopBar";

describe("TopBar", () => {
  const defaultProps = {
    visibleDays: 3 as const,
    onViewChange: vi.fn(),
    selectedDate: new Date(2025, 0, 15),
    onNavigate: vi.fn(),
    onToday: vi.fn(),
    onDateSelect: vi.fn(),
    onSearch: vi.fn(),
  };

  it("keeps the Afterglow asterisk decorative alongside the MK-TODO text", () => {
    render(<TopBar {...defaultProps} />);
    const wordmark = screen.getByText("MK-").parentElement!;
    expect(wordmark).toHaveTextContent(/^MK-TODO$/);
    expect(wordmark.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
  });

  it("calls onToday when TODAY button is clicked", async () => {
    const onToday = vi.fn();
    render(<TopBar {...defaultProps} onToday={onToday} />);
    await userEvent.click(screen.getByText("TODAY"));
    expect(onToday).toHaveBeenCalled();
  });

  it("calls onNavigate(-1) for previous day", async () => {
    const onNavigate = vi.fn();
    render(<TopBar {...defaultProps} onNavigate={onNavigate} />);
    await userEvent.click(screen.getByRole("button", { name: "Previous day" }));
    expect(onNavigate).toHaveBeenCalledWith(-1);
  });

  it("calls onNavigate(1) for next day", async () => {
    const onNavigate = vi.fn();
    render(<TopBar {...defaultProps} onNavigate={onNavigate} />);
    await userEvent.click(screen.getByRole("button", { name: "Next day" }));
    expect(onNavigate).toHaveBeenCalledWith(1);
  });

  it("calls onNavigate(-7) for previous week", async () => {
    const onNavigate = vi.fn();
    render(<TopBar {...defaultProps} onNavigate={onNavigate} />);
    await userEvent.click(screen.getByRole("button", { name: "Previous week" }));
    expect(onNavigate).toHaveBeenCalledWith(-7);
  });

  it("calls onNavigate(7) for next week", async () => {
    const onNavigate = vi.fn();
    render(<TopBar {...defaultProps} onNavigate={onNavigate} />);
    await userEvent.click(screen.getByRole("button", { name: "Next week" }));
    expect(onNavigate).toHaveBeenCalledWith(7);
  });

  it("calls onSearch when the search button is clicked", async () => {
    const onSearch = vi.fn();
    render(<TopBar {...defaultProps} onSearch={onSearch} />);
    await userEvent.click(screen.getByRole("button", { name: "Search" }));
    expect(onSearch).toHaveBeenCalled();
  });

  it("has a date picker button", () => {
    render(<TopBar {...defaultProps} />);
    expect(screen.getByRole("button", { name: "Pick a date" })).toBeInTheDocument();
  });

  it("opens the cheatsheet and restores focus on Escape", async () => {
    const user = userEvent.setup();
    render(<TopBar {...defaultProps} />);
    const help = screen.getByRole("button", { name: "Cheatsheet" });
    await user.click(help);
    const sheet = screen.getByRole("dialog", { name: "Cheatsheet" });
    for (const entry of ["!1", "!5", "!now", "!next", "Tab", "Dec 16", "Shift", "# Heading"]) {
      expect(sheet).toHaveTextContent(entry);
    }
    await user.keyboard("{Escape}");
    expect(sheet).not.toBeInTheDocument();
    expect(help).toHaveFocus();
  });

  it("reserves ? for help only outside text editing", async () => {
    const user = userEvent.setup();
    render(<><TopBar {...defaultProps} /><textarea aria-label="Task" /></>);
    const field = screen.getByLabelText("Task");
    await user.type(field, "Ready?");
    expect(field).toHaveValue("Ready?");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await user.click(screen.getByText("TODAY"));
    await user.keyboard("?");
    expect(screen.getByRole("dialog", { name: "Cheatsheet" })).toBeVisible();
  });
});
