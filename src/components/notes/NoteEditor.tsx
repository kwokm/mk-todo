"use client";
import { useLayoutEffect, useRef } from "react";
import { EditorView, keymap } from "@codemirror/view";
import {
  Annotation,
  Transaction,
  EditorState,
  StateField,
  StateEffect,
  Compartment,
} from "@codemirror/state";
import { history, historyKeymap, defaultKeymap } from "@codemirror/commands";
import { markdown } from "@codemirror/lang-markdown";
import { GFM } from "@lezer/markdown";
import type { DailyNote, Passage } from "@/lib/notes";
import { decorate } from "./decorate";

type Decor = { bookmarks: Passage[]; hits: Passage[]; current?: Passage };
const remoteChange = Annotation.define<boolean>();
const refresh = StateEffect.define<Decor>();
const focusEffect = StateEffect.define<boolean>();
const mode = new Compartment();
const access = (preview: boolean) => [
  EditorState.readOnly.of(preview),
  EditorView.editable.of(!preview),
];

export type Selection = Passage & {
  date: string;
  view: EditorView;
  text: string;
};
export function formatSelection(
  { view, from, to, text }: Selection,
  delimiter: string,
) {
  if (view.state.readOnly) return;
  const remove =
    text.startsWith(delimiter) &&
    text.endsWith(delimiter) &&
    text.length > 2 * delimiter.length;
  const insert = remove
    ? text.slice(delimiter.length, -delimiter.length)
    : delimiter + text + delimiter;
  view.dispatch({
    changes: { from, to, insert },
    selection: { anchor: from + insert.length },
  });
  view.focus();
}

type Props = {
  note: DailyNote;
  label: string;
  preview: boolean;
  hits: Passage[];
  current?: Passage;
  change: (note: DailyNote) => void;
  register: (date: string, view: EditorView | null) => void;
  select: (selection: Selection | null, action?: "task" | "bookmark") => void;
};
export function NoteEditor(props: Props) {
  const parent = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const latest = useRef(props);
  const date = props.note.date;
  useLayoutEffect(() => {
    latest.current = props;
  });
  useLayoutEffect(() => {
    const field = StateField.define({
      create(state) {
        const { note, hits, current } = latest.current;
        const { bookmarks } = note;
        return {
          bookmarks,
          hits,
          current,
          focused: false,
          ranges: decorate(state, false, bookmarks, hits, current),
        };
      },
      update(value, tr) {
        let { focused, hits, current, bookmarks } = value;
        for (const effect of tr.effects) {
          if (effect.is(focusEffect)) focused = effect.value;
          if (effect.is(refresh)) ({ hits, current, bookmarks } = effect.value);
        }
        if (tr.docChanged && !tr.annotation(remoteChange)) {
          bookmarks = bookmarks
            .map((b) => ({
              from: tr.changes.mapPos(b.from, 1),
              to: tr.changes.mapPos(b.to, -1),
            }))
            .filter(
              (b) =>
                b.to > b.from && tr.newDoc.sliceString(b.from, b.to).trim(),
            );
        }
        return {
          focused,
          hits,
          current,
          bookmarks,
          ranges: decorate(tr.state, focused, bookmarks, hits, current),
        };
      },
      provide: (f) => EditorView.decorations.from(f, (v) => v.ranges),
    });
    function selection(view: EditorView) {
      const { from, to } = view.state.selection.main;
      const text = view.state.doc.sliceString(from, to);
      return text.trim() ? { date, view, from, to, text } : null;
    }
    function shortcut(key: string, action: (s: Selection) => void) {
      return {
        key,
        run: (view: EditorView) => {
          const s = selection(view);
          if (!s) return false;
          action(s);
          return true;
        },
      };
    }
    const { note, register, preview, label } = latest.current;
    let frame = 0;
    const view = new EditorView({
      parent: parent.current!,
      doc: note.markdown,
      extensions: [
        markdown({ extensions: [GFM] }),
        history(),
        mode.of(access(preview)),
        EditorView.lineWrapping,
        EditorView.contentAttributes.of({
          "aria-label": label + " notes",
          spellcheck: "true",
          tabindex: "0",
        }),
        keymap.of([
          shortcut("Mod-b", (s) => formatSelection(s, "**")),
          shortcut("Mod-i", (s) => formatSelection(s, "*")),
          shortcut("Mod-Enter", (s) => latest.current.select(s, "task")),
          shortcut("Mod-Shift-b", (s) => latest.current.select(s, "bookmark")),
          ...defaultKeymap,
          ...historyKeymap,
        ]),
        EditorView.focusChangeEffect.of((_, on) => focusEffect.of(on)),
        field,
        EditorView.updateListener.of((update) => {
          if (
            update.docChanged &&
            !update.transactions.some((tr) => tr.annotation(remoteChange))
          )
            latest.current.change({
              ...latest.current.note,
              markdown: update.state.doc.toString(),
              bookmarks: update.state.field(field).bookmarks,
            });
          if (update.selectionSet || update.docChanged || update.focusChanged) {
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(() => {
              if (view.hasFocus) latest.current.select(selection(view));
            });
          }
        }),
      ],
    });
    viewRef.current = view;
    register(date, view);
    return () => {
      cancelAnimationFrame(frame);
      register(date, null);
      view.destroy();
      viewRef.current = null;
    };
  }, [date]);
  const { note, preview, hits, current } = props;
  useLayoutEffect(() => {
    const view = viewRef.current!;
    const effects: StateEffect<unknown>[] = [
      refresh.of({ bookmarks: note.bookmarks, hits, current }),
    ];
    if (view.state.readOnly !== preview)
      effects.push(mode.reconfigure(access(preview)));
    if (view.state.doc.toString() !== note.markdown) {
      view.dispatch({
        effects,
        changes: { from: 0, to: view.state.doc.length, insert: note.markdown },
        annotations: [
          remoteChange.of(true),
          Transaction.addToHistory.of(false),
        ],
      });
    } else view.dispatch({ effects });
  }, [note.markdown, note.bookmarks, preview, hits, current]);
  return <div ref={parent} />;
}
