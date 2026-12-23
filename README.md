# MK-TODO

A personally optimized todo list and productivity engine — built around a notebook-style UI with a multi-day calendar view and tabbed lists.

[App icon design and interactive prototypes](./reference/decisions/app-icon.md)

## Features

### Calendar View
- Multi-day column layout with a notebook-lined aesthetic — each day is a writable page
- By default, the calendar shows yesterday, today and tomorrow. The three-day view keeps the selected date in the center.
- Use **3 days** or **5 days** in the top bar when the calendar is at least 1,024 px wide. The five-day view starts with the selected date. Your browser remembers your choice.
- Mobile shows one day without the switch. Narrowing the calendar with Notes temporarily reduces the number of days shown.
- Navigate by day or week with slide transitions and swipe-to-navigate on mobile
- Today's column is highlighted with a purple accent. The calendar follows local midnight when viewing today, including after sleep. Browsing another date keeps it selected.

### Scheduling

Date shortcuts are case-insensitive. Write `Dinner @fri @7pm` and press Enter or click away. The task becomes **Dinner** on Friday at 7 PM. Reopening shows the clean title. Commands work as separate words anywhere outside Markdown code, links and headings. A new command changes only its own setting.

| Type | Result |
| --- | --- |
| `@tomorrow`, `@tom`, `@tomo` | Send to tomorrow. |
| `@yesterday`, `@yday` | Send to yesterday. |
| `@fri`, `@dec19`, `@Jan05`, `@9/16`, `@2027-01-15`, `@+3` | Send to a day. Yearless dates use the next occurrence, including today. |
| `@reading-list` | Send to the uniquely named Reading List. Type `@` to see choices. |
| `@7PM`, `@7:30am`, `@16:00` | Show a local time in the rule. These reminders do not send alerts. |
| `@16`, `@1630` | Set 4 PM or 4:30 PM in compact 24-hour time. Morning times also accept `@9` and `@930`. |
| `@off`, `!0` | Remove the time or clear priority, respectively. |

Timed tasks follow untimed work in each section, earliest first, above completed tasks. Focus still pins a task. Select a time to change or remove it.

Completed tasks start collapsed in each section. Select the count to expand them. The app remembers your choice for that section and reveals hidden search results.

### Tabbed Lists
- Organize todos into named tabs, each containing multiple lists
- Create, rename (double-click), and delete tabs with a confirmation dialog
- Drag a category tab left or right to change its position. On touch screens, hold first to drag or swipe to scroll. With a tab focused, press Alt/Option + ← or →. The order syncs across devices.
- Lists within a tab are displayed as side-by-side notebook columns on desktop and stacked vertically on mobile

### Daily notes

Open **Notes** in the top bar for today’s writing space. Scroll up for earlier days, or use the calendar to jump to any date. Muted dots mark written days. Purple dots mark bookmarked days. A date heading brings its tasks into view. Drag the panel edge or focus it and press an arrow key to resize.

Markdown renders as you type. The active line reveals its markup. Bookmark a whole day from its date row. To delete the note, choose × and confirm with the red check. Undo restores the note and its bookmark if the day is still empty. Select a passage to format it or create a task in a day or list. The note stays intact. The notebook icon on the task returns to the source day. Checkboxes in notes are local to the document.

- Cmd/Ctrl+F searches the open notebook. Enter and Shift+Enter cycle through matches.
- Cmd/Ctrl+K searches notes alongside tasks and lists.
- Changes autosave. Unsaved drafts survive reloads in the same tab. If another writer changes the same day, append your draft or discard it to load the saved version. When both writers only append, the shared prefix appears once.

### Todo Items
- Click any empty notebook line to create a new todo
- Open the **Cheatsheet** from the top bar or press `?` outside a text field for shortcuts and examples.
- Inline editing on click, with keyboard shortcuts (Enter to save, Escape to cancel)
- Mark complete with an animated check, drag-and-drop to reorder
- Inline markdown rendering: **bold**, *italic*, ~~strikethrough~~, `code`, [links](url), and auto-linked URLs
- Header syntax (`# heading`) renders as a styled label for section dividers

### Mobile Experience
- Draggable bottom sheet with three snap points (collapsed, half, full) and backdrop overlay
- Tap a task title or an empty line to edit. The toolbar above the keyboard has controls for subtasks, notes, priority and focus, time, moving, deleting, and saving. With a hardware keyboard, press Alt+Down in the title to reach the toolbar and Escape to return.
- Tap a checkmark to complete a task. Tap a priority, time, or details marker on the rule to change it directly. Tap a subtask title to reveal its move and delete controls.
- Swipe gestures on the calendar for quick day navigation

### Design
- Dark-first theme with purple (#9333ea) accents
- Fjalla One headings, Inter body text
- Notebook-lined background pattern with fade-on-hover scrollbars
- Smooth transitions: slide animations, fade-in/out, scale pop on complete, collapse on delete
- Respects `prefers-reduced-motion`

## Proposing feature changes

When proposing a feature or behavior change, consider whether agents should have the same capability through MCP. Include any recommended changes to tools, documentation, and shared agent skills alongside the feature proposal.

## Tech Stack

| Layer | Choice |
|-------|--------|
| Framework | [Next.js 16](https://nextjs.org) (App Router) |
| UI | [Tailwind CSS 4](https://tailwindcss.com), [shadcn/ui](https://ui.shadcn.com), [Radix UI](https://www.radix-ui.com) |
| State | [TanStack Query](https://tanstack.com/query) with optimistic updates |
| Drag & Drop | [dnd kit](https://dndkit.com) |
| Database | [Upstash Redis](https://upstash.com) (serverless) |
| Icons | [Lucide](https://lucide.dev) |

## Getting Started

```bash
# Clone and install (git hooks are configured automatically)
git clone https://github.com/kwokm/mk-todo.git
cd mk-todo
bun install

# Set up environment variables
cp .env.example .env
# Add your Upstash Redis credentials to .env

# Run the dev server
bun dev
```

Open [http://localhost:3000](http://localhost:3000) to use the app.

> **Note:** The git hooks directory (`.githooks/`) includes a pre-commit hook that rewrites private registry URLs in `bun.lock` to the public npm registry before each commit, ensuring CI/CD environments like Vercel can resolve packages.

## Agent access via MCP

### Hosted HTTP

Use the production origin followed by `/api/mcp` with a Streamable HTTP client. Send `Authorization: Bearer <token>` on each request through the client's secret store. Relative dates use America/Los_Angeles. The endpoint accepts POSTs without an open event stream or persistent session. A browser Origin must match the endpoint origin.

For your own deployment, generate 32 random bytes as a hex token. Store the token in a password manager and set the lowercase SHA-256 hex digest of the token string (no newline) as the sensitive production variable `MK_TODO_MCP_TOKEN_SHA256`. Deploy after setting or rotating it. A missing digest disables the endpoint. Retire older deployments with the old credential when rotating it.

The bearer grants all enabled tools. Its protection applies only to the MCP endpoint. Secure the regular web app and its API separately.

### Local stdio

The local `mk-todo` server uses the app's database directly. It runs over stdio without a web server or an open port. Enable it only for agents you trust to read and edit all tasks and enabled daily notes in that database.

Install the app's development dependencies with `bun install --frozen-lockfile --ignore-scripts`. Set `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` in the app's ignored `.env.local`. Keep credentials out of MCP settings. Run `bun run mcp` from this directory, or configure a client with absolute paths as shown below.

```json
{
  "mcpServers": {
    "mk-todo": {
      "command": "/absolute/path/to/bun",
      "args": ["--cwd", "/absolute/path/to/personal/mk-todo", "mcp/stdio.ts"]
    }
  }
}
```

| Tool | Example arguments | Behavior |
| --- | --- | --- |
| `reorder_tabs` | `{"tabIds":["planning","underlying","thoughts"]}` | Read `list_destinations` first. Supply every current category ID once in the desired order. Lists and tasks stay in their categories. |
| `list_destinations` | `{}` | Returns local today, tabs with IDs in left-to-right order, list keys, task options, `currentFocus` and `currentNext`. |
| `list_tasks` | `{"destination":"tomorrow"}` | Reads the day or list in display order. |
| `search_tasks` | `{"query":"dentist"}` | Finds up to 20 matches across days and lists. Use at least two characters. |
| `add_task` | `{"text":"Book dentist","destination":"2027-01-19","priority":2}` | Appends a task and returns its ID. |
| `edit_task` | `{"id":"TASK_ID","focused":true}` | Changes only supplied fields. |
| `move_task` | `{"id":"TASK_ID","from":"today","destination":"tomorrow","time":"16:00"}` | Move and optionally retime. A stale source fails. |
| `edit_subtask` | `{"id":"TASK_ID","subtaskId":"ITEM_ID","done":true}` | Change one item's text or completion without replacing its siblings. |
| `add_tasks` | `{"tasks":[{"text":"Pack","destination":"today"},{"text":"Depart","destination":"tomorrow","time":"07:30"}]}` | Validate and insert 1–25 tasks together in order. At most one task can be focused and one other can be next. |
| `list_unfinished` | `{"from":"2027-01-01","to":"2027-01-07"}` | Unfinished tasks across 1–93 inclusive calendar days. |
| `task_history` | `{"from":"2027-01-01","to":"2027-01-07","action":"completed"}` | Activity in the local date range. Optionally filter by task ID or action. |

Omitting the destination uses today in the time zone reported by `list_destinations`. For a named list, copy the exact `list:tabId:listId` key from `list_destinations`. For an edit, match the ID and location first. If a write times out, check whether it landed before retrying. The server exposes no delete tool. Visible browser tabs check for MCP changes every ten seconds. Refreshes wait for active task edits to finish.

Use structured `time` (24-hour HH:MM) and `noteDate` (YYYY-MM-DD) with `add_task`, `add_tasks` and `edit_task`. Send null to clear a field. A link points to the whole daily note and leaves its text unchanged.

For `list_unfinished`, `task_history` and `list_note_tasks`, pass `nextOffset` as `offset` until absent. Pages contain up to 50 results. History covers the latest 10,000 recorded events since tracking began. Actions include created, edited, completed, reopened, moved, deleted and restored. Titles reflect current task text and disappear on deletion. This history is for recaps and does not reconstruct older task contents.


### Priority and focus

Type `!1` (urgent), `!2` (high), `!fun` (personal enrichment), `!3` (medium), `!4` (low), `!5` (lowest), `!now` (focus) or `!next` (up next) as separate words anywhere in a task. Click the target, number or star for the same choices. Select any checked option again to clear it. Clearing a priority keeps the pin, and clearing a pin keeps the priority. Shortcuts disappear on save. Plain edits preserve priority, focus and next. Type another level to replace priority or `!0` to clear it. Priorities sort within headings. One focused task rises above its column until released, completed or replaced.

Type `Send proofs !next` or choose **Up next** to pin a task in [Coral](./reference/decisions/task-next.md). It appears directly below `!now` in the same day or list, or first in its own column. Choosing another next task anywhere releases the old one. Choose **Up next** again to remove the pin. Pins keep the existing priority and time.

Finishing `!now` leaves `!next` in Coral. Use `!now` on that task to promote it. A task can hold one pin. If you type both shortcuts, the last wins. Completing a pinned task clears its pin and reopening leaves it unpinned.

Use `!fun` for activities like cooking or learning a song. The [Sunset star](./reference/decisions/task-fun.md) marks these tasks between high and medium priority. For example, `Make fresh pasta !fun !now` also sets focus.

In days and named lists, checked tasks move below open tasks in their section, most recently checked first. Hover to see its saved priority. Reopening restores its priority position and leaves focus off.

Task creation and editing accept `priority` as 1 through 5, `"fun"` for personal enrichment, or null to clear and `focused` or `next` as true or false. For example, `edit_task` with `{"id":"TASK_ID","next":true}` sets Up next. Use `next:false` to clear it. Setting both pins true in one request is invalid. Prefer those fields over embedding shortcuts in text. Explicit fields win. Plain title edits preserve priority and both pins. Use `completed: false` to reopen. Headings cannot be ranked or pinned.


### Notes and subtasks

Click the chevron beside a task to show its notes and subtasks. The note icon on the parent opens the note editor directly. Clicking away saves the draft and hides the note and **Add subtask** field. Saved subtasks stay visible until you collapse the task.

- Press Tab while editing a title to open its notes, then Tab again for **Add subtask**. Shift+Tab moves back. Escape cancels the current edit and closes details.
- Click away or press Cmd/Ctrl+Enter to save a Markdown note. Empty notes disappear.
- Press Enter in a subtask to insert another directly below. On a blank line after a new task, Tab starts a subtask under it.
- On phones, hold and drag a subtask to reorder it. Tap the text to edit or reveal the move and delete buttons. While editing, a long press selects text. On larger screens, drag the grip to reorder. Alt+↑/↓ also works in the editor. Checking every item leaves the parent open.

Task creation and editing accept `notes` (up to 5,000 characters) and `checklist` (up to 50 items, 200 characters each). For example, `add_task` accepts `{"text":"Pack","notes":"Gate **4**","checklist":[{"text":"Passport"}]}`. New items receive IDs and default to unfinished.

A supplied checklist replaces the full list. Read the latest task before editing and send all items in order, preserving their `id`, `text` and `done` fields. Omitted fields on the parent stay unchanged. To clear notes send `""`. To clear subtasks send `[]`.

### Daily notes via MCP

Hosted and stdio clients can use the following tools. Set `MK_TODO_NOTES_MCP=off` on the server to hide the daily-note tools. The browser API uses the same access model as the rest of the web app. Protect the app and its API before storing private notes. The MCP bearer alone does not protect browser routes.

| Tool | Example | Behavior |
| --- | --- | --- |
| `list_note_tasks` | `{"date":"2026-12-17"}` | Find linked tasks across all days and lists. |
| `get_daily_notes` | `{"date":"2026-12-17"}` | Read one day, defaulting to today. Alternatively pass `from` and/or `to` for an inclusive range. |
| `search_notes` | `{"query":"research"}` | Find literal, case-insensitive passages with dates and offsets. Optionally limit the date range. |
| `append_note` | `{"markdown":"Test on Friday","heading":"Review"}` | Append to today or a supplied date. An optional heading names an existing section or creates one. |
| `edit_daily_notes` | `{"date":"2026-12-17","version":"VERSION_FROM_READ","markdown":"Revised text"}` | Change Markdown, the day’s `bookmarked` flag, or both. Use the latest version, or null for a missing day. |

Use YYYY-MM-DD dates and LF line endings. Each day holds up to 50,000 UTF-16 units. Use `bookmarked: true` or `false` when appending or editing to change the day’s bookmark. Omitted fields are preserved. To remove the entry, set `markdown` to an empty string and `bookmarked` to false. Ranges and search scan 20 saved days per page from newest to oldest. Pass back `before` until absent, including on empty search pages. For truncated matches, read those days directly.
