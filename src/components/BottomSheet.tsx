"use client";

import { useState, useRef, useCallback, type ReactNode } from "react";
import { cn } from "@/lib/utils";

export type SnapPoint = "collapsed" | "half" | "full";

interface BottomSheetProps {
  header: ReactNode;
  children: ReactNode;
  snap: SnapPoint;
  onSnapChange: (snap: SnapPoint) => void;
}

const SNAP_HEIGHTS: Record<SnapPoint, number> = {
  collapsed: 80,
  half: 45,
  full: 90,
};

/**
 * Height the sheet covers at the bottom of the screen, as a CSS length, so
 * content behind it can stop short and stay scrollable into view. Full mode
 * sits behind a backdrop, so it keeps the half-height inset rather than
 * squeezing the content behind to a sliver.
 */
export function sheetInset(snap: SnapPoint): string {
  return snap === "collapsed"
    ? `${SNAP_HEIGHTS.collapsed}px`
    : `${SNAP_HEIGHTS.half}dvh`;
}

export function BottomSheet({ header, children, snap, onSnapChange }: BottomSheetProps) {
  // Live height while the handle is being dragged; null when settled on a snap.
  const [dragHeight, setDragHeight] = useState<number | null>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const touchStartY = useRef(0);
  const touchStartHeight = useRef(0);
  const didDrag = useRef(false);

  const height =
    snap === "collapsed" ? `${SNAP_HEIGHTS.collapsed}px` : `${SNAP_HEIGHTS[snap]}dvh`;

  const handleTouchStart = useCallback((e: React.TouchEvent) => {
    touchStartY.current = e.touches[0].clientY;
    touchStartHeight.current = sheetRef.current?.offsetHeight ?? 0;
    didDrag.current = false;
  }, []);

  const handleTouchMove = useCallback((e: React.TouchEvent) => {
    const deltaY = touchStartY.current - e.touches[0].clientY;
    if (Math.abs(deltaY) > 5) didDrag.current = true;
    setDragHeight(touchStartHeight.current + deltaY);
  }, []);

  const handleTouchEnd = useCallback(() => {
    if (dragHeight !== null) {
      const heightPercent = (dragHeight / window.innerHeight) * 100;
      if (heightPercent > 70) {
        onSnapChange("full");
      } else if (heightPercent > 25) {
        onSnapChange("half");
      } else {
        onSnapChange("collapsed");
      }
    }
    setDragHeight(null);
  }, [dragHeight, onSnapChange]);

  const handleTap = useCallback(() => {
    if (didDrag.current) return;
    onSnapChange(snap === "collapsed" ? "half" : snap === "half" ? "full" : "collapsed");
  }, [snap, onSnapChange]);

  const style: React.CSSProperties =
    dragHeight !== null
      ? { height: `${dragHeight}px`, transition: "none" }
      : { height, transition: "height 300ms cubic-bezier(0.16, 1, 0.3, 1)" };

  const showBackdrop = snap === "full";

  return (
    <>
      <div
        className={cn(
          "fixed inset-0 z-30 bg-black/60 transition-opacity duration-300",
          showBackdrop ? "opacity-100" : "pointer-events-none opacity-0"
        )}
        onClick={() => onSnapChange("collapsed")}
      />
      <div
        data-list-sheet=""
        ref={sheetRef}
        className="fixed inset-x-0 bottom-0 z-40 flex flex-col rounded-t-xl bg-[#0a0a0a] shadow-[0_-4px_30px_rgba(0,0,0,0.5)]"
        style={style}
      >
      <div
        className="flex shrink-0 cursor-grab touch-none items-center justify-center pt-3 pb-3 active:cursor-grabbing"
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onClick={handleTap}
      >
        <div className="h-1.5 w-12 rounded-full bg-white/25" />
      </div>

      <div className="shrink-0">{header}</div>

      <div className={cn(
        "min-h-0 flex-1 overflow-y-auto overflow-x-hidden",
        snap === "collapsed" && "hidden"
      )}>
        {children}
      </div>
    </div>
    </>
  );
}
