// Resolve the hit while the rendered title is still in the document.
// Text nodes omit Markdown delimiters, so walk them in source order.
export function caretAtPoint(root: HTMLElement, source: string, x: number, y: number) {
  const position = document.caretPositionFromPoint?.(x, y);
  const range = position ? null : document.caretRangeFromPoint?.(x, y);
  const target = position?.offsetNode ?? range?.startContainer;
  const offset = position?.offset ?? range?.startOffset;
  if (!target || offset === undefined || !root.contains(target)) return source.length;

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let cursor = 0;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent ?? "";
    const start = source.indexOf(text, cursor);
    if (start < 0) break;
    if (node === target) {
      // WebKit may report the start of the following run at the end
      // of an emphasized word. Keep typing inside its closing delimiter.
      if (!offset && cursor && /^[*_~`]+$/.test(source.slice(cursor, start)) && /^\s/.test(text)) {
        return cursor;
      }
      return start + offset;
    }
    cursor = start + text.length;
    if (node.parentElement?.tagName === "A" && source.startsWith("](", cursor)) {
      cursor = source.indexOf(")", cursor) + 1 || cursor;
    }
  }
  return source.length;
}
