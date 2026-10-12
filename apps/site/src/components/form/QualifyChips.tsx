"use client";

import { useEffect, useRef, useState } from "react";
import { Rich } from "../content/Rich";

export function QualifyChips({ items }: { items: [string, number][] }) {
  const ref = useRef<HTMLDivElement>(null);
  const [on, setOn] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!document.documentElement.hasAttribute("data-motion")) {
      setOn(true);
      return;
    }
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setOn(true);
          io.disconnect();
        }
      },
      { threshold: 0.2 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <div className="q" ref={ref}>
      {items.map(([label, done], index) => (
        <span
          key={`${label}-${index}`}
          className={done ? `done is-armed${on ? " tick-on" : ""}` : ""}
          style={done && on ? { transitionDelay: `${index * 80}ms` } : undefined}
        >
          <Rich html={label} />
        </span>
      ))}
    </div>
  );
}
