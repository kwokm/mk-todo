"use client";

import { useState, useRef, useCallback, useEffect, type ReactNode } from "react";
import { cn } from "@/lib/utils";

interface BottomSheetProps {
  header: ReactNode;
  children: ReactNode;
  /** Height the sheet covers at the bottom of the screen, as a CSS length,
   *  so content behind it can stop short and stay scrollable into view. */
  onInsetChange?: (inset: string) => void;
}

type SnapPoint = "collapsed" | "half" | "full";

const SNAP_HEIGHTS: Record<SnapPoint, number> = {
  collapsed: 80,
  half: 45,
  full: 90,
};

export function BottomSheet({ header, children, onInsetChange }: BottomSheetProps) {
  const [snap, setSnap] = useState<SnapPoint>("half");
  // Live height while the handle is being dragged; null when settled on a snap.
  const [dragHeight, setDragHeight] = useState<number | null>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const touchStartY = useRef(0);
  const touchStartHeight = useRef(0);
  const didDrag = useRef(false);

  const getHeight = useCallback(() => {
    if (snap === "collapsed") return `${SNAP_HEIGHTS.collapsed}px`;
    return `${SNAP_HEIGHTS[snap]}dvh`;
  }, [snap]);

  // Full mode sits behind a backdrop, so the content behind keeps the
  // half-height inset instead of collapsing to a sliver.
  useEffect(() => {
    if (!onInsetChange) return;
    onInsetChange(snap === "collapsed" ? `${SNAP_HEIGHTS.collapsed}px` : `${SNAP_HEIGHTS.half}dvh`);
  }, [snap, onInsetChange]);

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
        setSnap("full");
      } else if (heightPercent > 25) {
        setSnap("half");
      } else {
        setSnap("collapsed");
      }
    }
    setDragHeight(null);
  }, [dragHeight]);

  const handleTap = useCallback(() => {
    if (didDrag.current) return;
    setSnap((prev) => {
      if (prev === "collapsed") return "half";
      if (prev === "half") return "full";
      return "collapsed";
    });
  }, []);

  const style: React.CSSProperties =
    dragHeight !== null
      ? { height: `${dragHeight}px`, transition: "none" }
      : { height: getHeight(), transition: "height 300ms cubic-bezier(0.16, 1, 0.3, 1)" };

  const showBackdrop = snap === "full";

  return (
    <>
      <div
        className={cn(
          "fixed inset-0 z-30 bg-black/60 transition-opacity duration-300",
          showBackdrop ? "opacity-100" : "pointer-events-none opacity-0"
        )}
        onClick={() => setSnap("collapsed")}
      />
      <div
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
