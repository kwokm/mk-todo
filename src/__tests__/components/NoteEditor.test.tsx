import { fireEvent, render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { EditorView } from "@codemirror/view";
import { NoteEditor } from "@/components/notes/NoteEditor";
import { emptyNote } from "@/lib/notes";

function setup(markdown: string) {
  let view!: EditorView;
  const change = vi.fn();
  const { container } = render(
    <NoteEditor
      note={{ ...emptyNote("2026-12-17"), markdown }}
      label="Today"
      hits={[]}
      change={change}
      select={vi.fn()}
      register={(_, editor) => {
        if (editor) view = editor;
      }}
    />,
  );
  return { view, change, links: () => Array.from(container.querySelectorAll("a")) };
}

describe("note links", () => {
  it("links existing plain URLs and preserves punctuation and Markdown", () => {
    const { links, change } = setup(
      "Staging: https://d38lryn12jur8s.cloudfront.net\n" +
        "See (www.example.org), [camp](https://example.org/camp).\n" +
        "`https://example.org/code` [unsafe](javascript:alert)\n" +
        "~~~\nhttps://example.org/fence\n~~~",
    );
    expect(links().map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["https://d38lryn12jur8s.cloudfront.net", "https://d38lryn12jur8s.cloudfront.net"],
      ["www.example.org", "https://www.example.org"],
      ["camp", "https://example.org/camp"],
    ]);
    expect(change).not.toHaveBeenCalled();
  });

  it("opens links by click or Enter without editing the note", () => {
    const url = "https://example.org/camp";
    const { links, change } = setup(url);
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    try {
      fireEvent.click(links()[0]);
      fireEvent.keyDown(links()[0], { key: "Enter" });
      expect(open).toHaveBeenCalledTimes(2);
      expect(open).toHaveBeenCalledWith(url, "_blank", "noopener,noreferrer");
      expect(change).not.toHaveBeenCalled();
    } finally {
      open.mockRestore();
    }
  });

  it("updates the destination as a URL is edited, keeping the stored text plain", () => {
    const { view, links, change } = setup("");
    view.focus();
    const url = "https://example.org/path?q=camp&year=2027";
    view.dispatch({ changes: { from: 0, insert: url } });
    view.dispatch({ changes: { from: url.length, insert: "#forms" } });
    expect(links()[0].href).toBe(url + "#forms");
    expect(links()[0].target).toBe("_blank");
    expect(change.mock.lastCall?.[0].markdown).toBe(url + "#forms");
  });
});
