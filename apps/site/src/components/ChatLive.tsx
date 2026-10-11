"use client";

import { useEffect, useState, type ReactNode } from "react";

/** Plays the hero thread once. Reduced motion and the server render keep every line visible. */
export function ChatLive({ children }: { children: ReactNode }) {
  const [live, setLive] = useState(false);

  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) return;
    const frame = window.requestAnimationFrame(() => setLive(true));
    return () => window.cancelAnimationFrame(frame);
  }, []);

  return <div className={live ? "device is-live" : "device"}>{children}</div>;
}
