# Task controls

**Selected December 17, 2026 · D — Right-edge activation**

[Open the interactive comparison](./task-controls.html) in a browser. It works offline with sample tasks. Keep **Link hovers** on and move across the second title, then toward the dots in D. Try **Wide columns** to compare the day view. Reset restores the samples.

![The four options with the second task hovered. D shows only a checkmark and dots until the pointer reaches the right edge.](./task-controls.png)

## Why D

Five hidden actions used about 100 px in every plain task. In a narrow list, even “standardize slide-creator” wrapped onto a second line. Moving the controls over the title restores that space. Waiting until the pointer reaches the edge also keeps the end of the title readable while scanning down the list.

| Option | What happens on hover | Tradeoff |
| --- | --- | --- |
| A · Fading overlay | All actions fade in over the title. | Direct access, but moving down the list obscures long titles. |
| B · Floating toolbar | A raised strip separates the actions from the text. | Clear boundaries add visual weight to a quiet notebook. |
| C · Progressive disclosure | Two actions and a menu appear. | Covers less text, with an extra click for the remaining actions. |
| **D · Right-edge activation** | **A checkmark and dots appear. Moving to the dots reveals the actions.** | **Keeps the title readable at the cost of a little pointer travel.** |

## Interaction details

- Day tasks, list tasks, and subtasks use the same gesture. The rightmost 38 px of the first line reveal the actions. Moving left across the controls keeps them open. The overlay leaves line breaks and row height unchanged.
- Priority, note, and subtask indicators stay on the rule. They work independently of the toolbar.
- Editing leaves the full text area clear. Keyboard focus reveals each row’s controls directly. Menus and delete confirmation keep them visible.
- Touch layouts keep their visible controls. The playspace simulates the pointer designs, and its sample actions never change the app’s data.
