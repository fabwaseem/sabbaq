"use client";

import { useEffect, useRef, useState } from "react";
import { heroView, type HeroFlags } from "@/lib/hero";
import type { Locale } from "@/lib/config";
import { text, type Dict } from "@/lib/types";
import { Rich } from "./Rich";
import { Check } from "./Icons";

const TYPING: Record<Locale, string> = { en: "typing…", ar: "يكتب…" };
const FINAL = heroView(0, false);

function held(on: boolean) {
  return on ? "hero-held hero-show" : "hero-held";
}

export function HeroChat({ locale, copy }: { locale: Locale; copy: Dict }) {
  const phone = copy.phone as Dict;
  const msgs = phone.msgs as unknown[];
  const stageRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<HeroFlags>(() => heroView(0, true));
  const [motion, setMotion] = useState(false);

  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const hold = (window as Window & { __sabbaqHold?: number | "typing" }).__sabbaqHold;
    if (reduce && hold == null) {
      setMotion(false);
      setView(FINAL);
      return;
    }
    setMotion(true);
    const stage = stageRef.current;
    if (!stage) return;
    let raf = 0;
    let acc = hold === "typing" ? 400 : typeof hold === "number" ? hold : 0;
    let last = 0;
    let started = false;
    let stopped = false;

    const paint = (ms: number) => setView(heroView(ms, true));

    const frame = (now: number) => {
      if (stopped) return;
      if (!last) last = now;
      if (!document.hidden && hold == null) acc += now - last;
      last = now;
      paint(acc);
      if (hold == null && acc < 5600) raf = requestAnimationFrame(frame);
    };

    const start = () => {
      if (started) return;
      started = true;
      paint(acc);
      if (hold == null) raf = requestAnimationFrame(frame);
    };

    const idle = window.requestIdleCallback ?? ((cb: IdleRequestCallback) => window.setTimeout(() => cb({ didTimeout: false, timeRemaining: () => 0 } as IdleDeadline), 300));
    let idleId: number | null = null;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        io.disconnect();
        idleId = idle(start, { timeout: 300 }) as unknown as number;
      },
      { threshold: 0.4 },
    );
    io.observe(stage);
    return () => {
      stopped = true;
      io.disconnect();
      cancelAnimationFrame(raf);
      if (idleId != null && window.cancelIdleCallback) window.cancelIdleCallback(idleId);
    };
  }, []);

  const in1 = msgs[0] as [string, string, string];
  const ai1 = msgs[1] as [string, string, string, string];
  const quick = msgs[2] as [string, string[]];
  const in2 = msgs[3] as [string, string, string];
  const ai2 = msgs[4] as [string, string, string, string];
  const sys = msgs[5] as [string, string];

  return (
    <div className="stage" aria-hidden="true" ref={stageRef}>
      <div className="device">
        <div className="phone">
          <div className="scr" lang={locale}>
          <div className="bar">
            <span className="av">PC</span>
            <div>
              <b>{text(phone.name)}</b>
              <small>{view.typing && motion ? TYPING[locale] : text(phone.status)}</small>
            </div>
          </div>
          <div className="sb-thread">
            <div className="sb-bubble sb-bubble--in">
              <Rich html={in1[1]} />
              <div className="sb-bubble__meta">
                <time>{in1[2]}</time>
              </div>
            </div>
            <div className="bubble-slot bubble-slot--ai">
              {motion && view.typing && !view.ai1 ? (
                <span className="typing-pill">
                  <i />
                  <i />
                  <i />
                </span>
              ) : null}
              <div className={`sb-bubble sb-bubble--ai ${held(view.ai1)}`}>
                <div className="sb-bubble__label">{ai1[1]}</div>
                <Rich html={ai1[2]} />
                <div className="sb-bubble__meta">
                  <time>{ai1[3]}</time>
                  <span className={`tick is-read${view.tick1 ? " tick-on" : ""}`}>✓✓</span>
                </div>
              </div>
            </div>
            <div className={`sb-quick ${held(view.quick)}`}>
              {quick[1].map((label) => (
                <span key={label}>
                  <Rich html={label} />
                </span>
              ))}
            </div>
            <div className={`sb-bubble sb-bubble--in ${held(view.in2)}`}>
              <Rich html={in2[1]} />
              <div className="sb-bubble__meta">
                <time>{in2[2]}</time>
              </div>
            </div>
            <div className="bubble-slot bubble-slot--ai">
              {motion && view.typing && view.ai1 && !view.ai2 ? (
                <span className="typing-pill">
                  <i />
                  <i />
                  <i />
                </span>
              ) : null}
              <div className={`sb-bubble sb-bubble--ai ${held(view.ai2)}`}>
                <div className="sb-bubble__label">{ai2[1]}</div>
                <Rich html={ai2[2]} />
                <div className="sb-bubble__meta">
                  <time>{ai2[3]}</time>
                  <span className={`tick is-read${view.tick2 ? " tick-on" : ""}`}>✓✓</span>
                </div>
              </div>
            </div>
            <div className={`sb-system ${held(view.system)}`}>{sys[1]}</div>
          </div>
          </div>
        </div>
      </div>
      <div className={`float f1 ${held(view.float1)}`}>
        <div className="lbl">{text(copy.f1_lbl)}</div>
        <div style={{ marginTop: 9 }}>
          <span className="sla sla-ok">
            <Check />
            {text(copy.f1_chip)}
          </span>
        </div>
        <p style={{ marginTop: 9 }}>
          <Rich html={text(copy.f1_txt)} />
        </p>
      </div>
      <div className={`float f2 ${held(view.float2)}`}>
        <div className="lbl">{text(copy.f2_lbl)}</div>
        <div style={{ marginTop: 9 }}>
          <span className="sla sla-live">
            <i />
            4:12
          </span>
        </div>
      </div>
    </div>
  );
}
