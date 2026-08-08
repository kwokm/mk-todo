"use client";

import { useState, useEffect } from "react";

export type Viewport = "mobile" | "tablet" | "desktop";

/**
 * Single source of truth for the app's hard-coded breakpoints
 * (mobile < 768, tablet 768–1023, desktop ≥ 1024). Returns null on the
 * server and first client render so SSR HTML never guesses a viewport.
 */
export function useViewport(): Viewport | null {
  const [viewport, setViewport] = useState<Viewport | null>(null);

  useEffect(() => {
    function update() {
      const w = window.innerWidth;
      setViewport(w < 768 ? "mobile" : w < 1024 ? "tablet" : "desktop");
    }
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);

  return viewport;
}
