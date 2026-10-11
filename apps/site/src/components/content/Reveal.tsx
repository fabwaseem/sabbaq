"use client";

import { useEffect, useRef, type ReactNode } from "react";

export function Reveal({
  children,
  className = "",
  delay = 0,
}: {
  children: ReactNode;
  className?: string;
  delay?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let settle = 0;
    const arm = () => {
      el.classList.add("is-in");
      // After the entrance resolves, drop the stagger delay so hover transitions respond instantly.
      settle = window.setTimeout(() => {
        el.style.transitionDelay = "";
        el.classList.add("is-set");
      }, 950 + delay);
    };
    if (!document.documentElement.hasAttribute("data-motion")) {
      el.classList.add("is-in", "is-set");
      el.style.transitionDelay = "";
      return;
    }
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          arm();
          io.disconnect();
        }
      },
      { threshold: 0.2 },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      window.clearTimeout(settle);
    };
  }, [delay]);
  return (
    <div ref={ref} className={`reveal-pending ${className}`.trim()} style={delay ? { transitionDelay: `${delay}ms` } : undefined}>
      {children}
    </div>
  );
}
