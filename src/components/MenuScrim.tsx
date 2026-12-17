"use client";

import type { SyntheticEvent } from "react";
import { createPortal } from "react-dom";

/**
 * Keep presses and keys inside a row's control from reaching the row's
 * sortable wrapper, so a press that wanders on it can't drag the row.
 */
export const contain = (e: SyntheticEvent) => e.stopPropagation();

/**
 * While a row's menu is open, takes any press outside it and only closes it,
 * so nothing beneath is edited, created or dragged. A modal menu would block
 * the page too, but leave a touch outside with nothing to close it. Pair it
 * with `onPointerDownOutside={(e) => e.preventDefault()}` on the menu, so the
 * menu closes on the scrim's click, once the press is spent.
 */
export function MenuScrim({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null;
  return createPortal(
    <div
      aria-hidden
      data-menu-scrim=""
      className="fixed inset-0 z-40"
      onPointerDown={contain}
      onMouseDown={contain}
      onTouchStart={contain}
      onClick={(e) => {
        contain(e);
        onClose();
      }}
    />,
    document.body
  );
}
