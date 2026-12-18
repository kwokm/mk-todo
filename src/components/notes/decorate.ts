import { Decoration, EditorView, WidgetType } from "@codemirror/view";
import type { EditorState, Line, Range } from "@codemirror/state";
import { syntaxTree } from "@codemirror/language";
import type { Passage } from "@/lib/notes";
// Keep Markdown as the underlying document. Reveal delimiters on the active line only.
// Widgets and text decorations never inject note HTML into the DOM.
class Token extends WidgetType {
  constructor(readonly symbol: string) {
    super();
  }
  eq(w: Token) {
    return w.symbol === this.symbol;
  }
  toDOM(view: EditorView) {
    if (this.symbol.startsWith("[")) {
      const x = document.createElement("input");
      x.className = "checkmark";
      x.type = "checkbox";
      x.checked = this.symbol !== "[ ]";
      x.setAttribute("aria-label", "Toggle checklist item");
      x.onchange = () => {
        const at = view.posAtDOM(x);
        const line = view.state.doc.lineAt(at);
        const index = line.text.search(/\[[ xX]\]/);
        if (index >= 0)
          view.dispatch({
            changes: {
              from: line.from + index + 1,
              to: line.from + index + 2,
              insert: x.checked ? "x" : " ",
            },
          });
      };
      return x;
    }
    const span = document.createElement("span");
    span.className = this.symbol === "rule" ? "md-rule" : "md-marker";
    span.textContent = this.symbol === "rule" ? "" : this.symbol;
    return span;
  }
}
export function decorate(
  state: EditorState,
  focused: boolean,
  hits: Passage[],
  current?: Passage,
) {
  const ranges: Range<Decoration>[] = [],
    doc = state.doc,
    active = focused ? doc.lineAt(state.selection.main.head).number : 0;
  const add = (d: Decoration, f: number, t: number) => {
    if (t > f) ranges.push(d.range(f, t));
  };
  const lineClass = (ln: Line, cls: string) =>
    ranges.push(Decoration.line({ class: cls }).range(ln.from));
  const mark = (cls: string, f: number, t: number, options = {}) =>
    add(Decoration.mark({ class: cls, ...options }), f, t);
  const link = (from: number, to: number, href: string) =>
    mark("md-link", from, to, {
      tagName: "a",
      attributes: { href, target: "_blank", rel: "noopener noreferrer", tabindex: "0" },
    });
  const replace = (f: number, t: number, s: string) =>
    add(Decoration.replace(s ? { widget: new Token(s) } : {}), f, t);
  const marker = (f: number, t: number, show = false, s = "") =>
    show ? mark("md-marker", f, t) : replace(f, t, s);
  syntaxTree(state).iterate({
    enter(node) {
      const { name, from: f, to: t } = node,
        ln = doc.lineAt(f),
        show = ln.number === active,
        raw = doc.sliceString(f, t);
      if (name.startsWith("ATXHeading"))
        lineClass(ln, "md-h" + Math.min(3, +name.slice(-1)));
      if (name === "HeaderMark" || name === "QuoteMark") {
        marker(f, t + (doc.sliceString(t, t + 1) === " " ? 1 : 0), show);
        if (name === "QuoteMark") lineClass(ln, "md-quote");
      }
      if (name === "ListMark" && !/^\d/.test(raw)) {
        const task = /^\s+\[[ xX]\]/.test(doc.sliceString(t, ln.to));
        marker(f, t + (task ? 1 : 0), show, task ? "" : "•");
      }
      if (name === "TaskMarker") {
        marker(f, t, show, raw);
        if (raw !== "[ ]") mark("checked", t, ln.to);
      }
      if (name === "HorizontalRule") marker(f, t, show, "rule");
      if (name === "FencedCode") {
        for (let i = ln.number; i <= doc.lineAt(t).number; i++)
          lineClass(doc.line(i), "md-fence");
      }
      if (["EmphasisMark", "StrikethroughMark", "CodeMark"].includes(name))
        marker(f, t, show);
      const cls = {
        StrongEmphasis: "md-bold",
        Emphasis: "md-em",
        Strikethrough: "md-strike",
        InlineCode: "md-code",
      }[name];
      if (cls) mark(cls, f, t);
      // GFM already separates trailing punctuation and skips code blocks.
      if (name === "URL" && /^(?:https?:\/\/|www\.)/i.test(raw)) {
        const parent = node.node.parent?.name;
        if (parent !== "Link" && parent !== "Image" && parent !== "LinkReference")
          link(f, t, /^www\./i.test(raw) ? "https://" + raw : raw);
      }
      if (name === "Link") {
        const m = /^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/.exec(raw);
        if (m) {
          marker(f, f + 1, show);
          marker(f + 1 + m[1].length, t, show);
          if (show) mark("md-link", f + 1, f + 1 + m[1].length);
          else link(f + 1, f + 1 + m[1].length, m[2]);
          return false;
        }
      }
    },
  });
  for (let i = 1; i <= doc.lines; i++) {
    const l = doc.line(i);
    for (const m of l.text.matchAll(/==([^=]+)==/g)) {
      const a = l.from + m.index!,
        b = a + m[0].length;
      marker(a, a + 2, i === active);
      marker(b - 2, b, i === active);
      mark("highlight", a + 2, b - 2);
    }
  }
  for (const r of hits)
    if (r.to <= doc.length) mark(r === current ? "here" : "hit", r.from, r.to);
  return Decoration.set(ranges, true);
}
