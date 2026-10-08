"use client";

import { LazyMotion, MotionConfig, domAnimation } from "motion/react";
import { useLayoutEffect, type ReactNode } from "react";

export function MotionRoot({ children }: { children: ReactNode }) {
  useLayoutEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) document.documentElement.removeAttribute("data-motion");
    else document.documentElement.setAttribute("data-motion", "on");
  }, []);
  return (
    <LazyMotion features={domAnimation} strict>
      <MotionConfig reducedMotion="user">{children}</MotionConfig>
    </LazyMotion>
  );
}
