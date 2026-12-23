# Up next

**Selected December 23, 2026 · 03 Coral**

[Open the ten-color comparison](./task-next.html). The left preview opens on Coral at 28%. Toggle focus and the priority rules to see how the treatments overlap.

Use `!next` for the task you plan to pick up after the current one. A full-row wash connects it visually to `!now`. Coral distinguishes it from purple, and the lighter title keeps the current task prominent. The [priority rule](./task-priority.md) stays visible, including the [Sunset star](./task-fun.md).

## Appearance

Use a 3 px left edge in `#FF8788` and a medium-weight title. Fade `#FF5355` from 28% opacity at the right through 13.44% at the midpoint to 1.26% at the left. The existing purple focus row stays bold.

## Behavior

- One unfinished task can be next across all days and named lists. It sits below the focused task if they share a column. Otherwise each sits first in its own column.
- Moving between now and next preserves priority, time and manual order. Clearing a pin returns the task to its previous section.
- Completing the focused task leaves the next task in Coral. Promotion is explicit. Completion clears only the completed task’s pin. Undoing deletion restores a pin only if it is still free.
- MCP exposes `next` alongside `focused`, and `currentNext` alongside `currentFocus` in `list_destinations`.
