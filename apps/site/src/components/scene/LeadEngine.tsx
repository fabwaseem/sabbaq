"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { CssScene } from "./CssScene";

const EngineCanvas = dynamic(() => import("./EngineCanvas"), { ssr: false });

export function LeadEngine({ labels }: { labels: string[] }) {
  const progress = useRef(0);
  const [step, setStep] = useState(0);
  const [mode, setMode] = useState<"css" | "webgl">("css");
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const narrow = window.matchMedia("(max-width: 767px)").matches;
    let gl = false;
    try {
      const canvas = document.createElement("canvas");
      gl = Boolean(canvas.getContext("webgl2") || canvas.getContext("webgl"));
    } catch {
      gl = false;
    }
    const next = !reduce && !narrow && gl ? "webgl" : "css";
    const frame = requestAnimationFrame(() => setMode(next));
    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) return;
    let frame = 0;
    let visible = true;
    const started = performance.now();
    const tick = (now: number) => {
      if (visible) {
        const t = ((now - started) % 18000) / 18000;
        progress.current = t;
        const next = Math.min(labels.length - 1, Math.floor(t * labels.length));
        setStep((current) => (current === next ? current : next));
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    const node = host.current;
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry?.isIntersecting ?? true;
    });
    if (node) observer.observe(node);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [labels.length]);

  const label = labels[step] ?? labels[0] ?? "";

  return (
    <div className="engine" ref={host}>
      <div className="engine-stage">
        {mode === "webgl" ? <EngineCanvas progress={progress} /> : <CssScene step={step} label={label} />}
        {mode === "webgl" ? (
          <p className="scene-step scene-step-overlay">
            <bdi dir="ltr">{String(step + 1).padStart(2, "0")}</bdi>
            <span>{label}</span>
          </p>
        ) : null}
      </div>
    </div>
  );
}
