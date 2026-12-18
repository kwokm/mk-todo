import { notebookRows } from "@/lib/completed";
import type { Todo } from "@/lib/types";

it("starts collapsed in every section and reveals only the requested group", () => {
  const rows = ["A","B","C","# Work","D","E"].map(text => ({
    id:text, text, completed: ["B","C","E"].includes(text),
  })) as Todo[];
  const collapsed = notebookRows(rows, new Set());
  expect(collapsed).toEqual([
    rows[0], { section: "root", count: 2, hiddenIds: ["B", "C"] },
    rows[3], rows[4], { section: "# Work", count: 1, hiddenIds: ["E"] },
  ]);
  const result = notebookRows(rows, new Set(["# Work"]));
  expect(result.map(row => "section" in row ? row.section : row.text))
    .toEqual(["A","root","# Work","D","# Work","E"]);
  expect(result[1]).toMatchObject({count:2});
  expect(notebookRows(rows, new Set(["root", "# Work"]))).toHaveLength(8);
});
