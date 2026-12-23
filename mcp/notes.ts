import { notifyClients } from "@/lib/notify";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  NoteError,
  appendNote,
  editNote,
  getNote,
  noteDate,
  noteFailure,
  notePage,
  noteRange,
  noteText,
  noteVersion,
} from "@/lib/note-store";
import { matches } from "@/lib/notes";

async function result(run: () => Promise<unknown>, write = false) {
  try {
    const value = await run();
    if (write) await notifyClients();
    return {
      content: [{ type: "text" as const, text: JSON.stringify(value) }],
    };
  } catch (e) {
    return {
      isError: true,
      content: [{ type: "text" as const, text: noteFailure(e).error }],
    };
  }
}

export function registerNotes(server: McpServer, today: () => string) {
  const date = noteDate
    .optional()
    .describe(
      "YYYY-MM-DD. Defaults to today in the list_destinations time zone.",
    );
  const read = { readOnlyHint: true, openWorldHint: false };
  server.registerTool(
    "get_daily_notes",
    {
      description:
        "Read a daily Markdown note with version and bookmarked status. Alternatively, use from and/or to for an inclusive range, newest first. Pass returned before to continue.",
      inputSchema: noteRange.extend({ date }),
      annotations: read,
    },
    (args) =>
      result(async () => {
        const { date, ...range } = args;
        if (!Object.keys(range).length) return getNote(date ?? today());
        if (date) throw new NoteError("Use date or a range");
        return notePage(range);
      }),
  );
  server.registerTool(
    "search_notes",
    {
      description:
        "Search daily notes for literal text, optionally between from and to. Returns dated passages, newest days first. Pass before to continue even if this page has no hits.",
      inputSchema: noteRange.extend({
        query: z.string().trim().min(1).max(500),
      }),
      annotations: read,
    },
    ({ query, ...range }) =>
      result(async () => {
        const { notes, before } = await notePage(range);
        const results = matches(notes, query, 101);
        return {
          results: results.slice(0, 100),
          truncated: results.length > 100,
          before,
        };
      }),
  );
  server.registerTool(
    "append_note",
    {
      description:
        "Append Markdown to a day. Optionally insert at the end of a named heading (without #), creating the section if missing. Do not repeat a successful write.",
      inputSchema: z
        .object({
          date,
          bookmarked: z.boolean().optional(),
          markdown: noteText.refine((s) => !!s.trim()),
          heading: z
            .string()
            .trim()
            .min(1)
            .max(200)
            .regex(/^[^\r\n]+$/)
            .optional(),
        })
        .strict(),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    ({ date, markdown, heading, bookmarked }) =>
      result(() => appendNote(date ?? today(), markdown, heading, bookmarked), true),
  );
  server.registerTool(
    "edit_daily_notes",
    {
      description:
        "Update a day using its version from get_daily_notes (null for a missing day). Supply markdown, bookmarked or both. Omitted fields are preserved. Set markdown to an empty string and bookmarked to false to delete. Reread on conflict.",
      inputSchema: z
        .object({
          date: noteDate,
          version: noteVersion,
          markdown: noteText.optional(),
          bookmarked: z.boolean().optional(),
        })
        .strict(),
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        openWorldHint: false,
      },
    },
    ({ date, version, markdown, bookmarked }) =>
      result(() => editNote(date, version, markdown, bookmarked), true),
  );
}
