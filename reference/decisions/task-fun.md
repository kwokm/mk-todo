# Personal enrichment priority

**Selected December 22, 2026 · 06 — Sunset**

Use `!fun` to make room for activities that enrich daily life, such as cooking a new dish, practicing guitar or learning to sketch. Give them a place between high and medium priority so they stay visible alongside work.

[Open the offline comparison](./task-fun.html). Select a solid color on the left and a gradient on the right. Switch between Open, Focused and Done to see how each interacts with the rest of the list. The prototype uses sample tasks only.

![Honey and Sunset compared on the same task between priorities 2 and 3, with all ten color options below.](./task-fun.png)

## Why Sunset

The four-point star distinguishes enrichment from numbered priorities even without color. Sunset runs from violet through pink and orange to gold, distinct from the green 2 above it and the blue 3 below it. Keeping the color on the [title rule](./task-priority.md) leaves the title easy to read and the purple focus background available for `!now`.

Honey (01) was the quietest alternative. Prism (07) had the most color, including the green and blue already used by the adjacent priorities. The prototype preserves all ten options at task-row scale.

## Visual details

- Keep the 1 px gray rule and its neutral first 5%. Fade into violet `#CB82FF` at 22%, pink `#FF639A` at 48%, orange `#FF9161` at 74% and gold `#FFCE60` at 100%. Use 60% opacity for the first three stops and about 75% for gold.
- Center the 15 px star on the rule in the same position as a priority number. Use the four colors at full strength on a diagonal across the star. Retain the existing button target and the accessible name “Personal enrichment.”
- Search and rollover use the star beside the task. The picker and cheatsheet pair it with `!fun` and the full name.

## Behavior

- In a day or named list, the order within each section is `!1`, `!2`, `!fun`, `!3`, `!4`, `!5`, then unmarked tasks. Keep the existing rules for focus, chronological reminders and completed groups.
- A task has one priority. The last priority shortcut wins, `!0` clears it, and ordinary edits preserve it. The saved title stays clean.
- `!now` can coexist with `!fun`. Completion clears focus and hides the rule and star. Hovering over a completed task on desktop reveals the saved priority. Reopening restores the star and rank without restoring focus. The prototype shows the completed group expanded for comparison.
- Use `"priority": "fun"` in MCP. The order of `taskOptions.priorities` in `list_destinations` defines the rank. Existing numeric priorities retain their values.
