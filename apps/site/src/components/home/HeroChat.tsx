"use client";

import { useEffect, useRef, useState } from "react";
import { heroView, type HeroFlags } from "@/lib/hero";
import type { Locale } from "@/lib/config";
import { text, type Dict } from "@/lib/types";
import { Rich } from "../content/Rich";
import { Check } from "../Icons";

const TYPING: Record<Locale, string> = { en: "typing…", ar: "يكتب…" };
const ONLINE: Record<Locale, string> = { en: "online", ar: "متصل" };
const TODAY: Record<Locale, string> = { en: "Today", ar: "اليوم" };
const LOCK: Record<Locale, string> = {
  en: "Messages are end-to-end encrypted",
  ar: "الرسائل مشفّرة تشفيراً تاماً بين الطرفين",
};
const COMPOSE: Record<Locale, string> = { en: "Message", ar: "رسالة" };
const FINAL = heroView(0, false);
/** Hold the finished chat, then replay. */
const LOOP = 9000;
const HOLD_FROM = 6400;

function held(on: boolean) {
  return on ? "hero-held hero-show" : "hero-held";
}

export function HeroChat({
  locale,
  copy,
  replyAr,
  replyEn,
}: {
  locale: Locale;
  copy: Dict;
  replyAr: string;
  replyEn: string;
}) {
  const phone = copy.phone as Dict;
  const msgs = phone.msgs as unknown[];
  const stageRef = useRef<HTMLDivElement>(null);
  const threadRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<HeroFlags>(() => heroView(0, true));
  const [motion, setMotion] = useState(false);

  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const fine = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
    const hold = (window as Window & { __sabbaqHold?: number | "typing" }).__sabbaqHold;
    const stage = stageRef.current;
    if (reduce && hold == null) {
      setMotion(false);
      setView(FINAL);
      return;
    }
    setMotion(true);
    if (!stage) return;
    let raf = 0;
    let acc = hold === "typing" ? 400 : typeof hold === "number" ? hold : 0;
    let last = 0;
    let stopped = false;
    let onscreen = false;
    let playing = false;

    const paint = (ms: number) => {
      const cycle = hold == null ? ms % LOOP : ms;
      setView(heroView(cycle >= HOLD_FROM ? 5600 : cycle, true));
    };

    const frame = (now: number) => {
      if (stopped) return;
      if (!last) last = now;
      if (!document.hidden && onscreen && hold == null) acc += now - last;
      last = now;
      paint(acc);
      raf = requestAnimationFrame(frame);
    };

    const start = () => {
      if (playing) return;
      playing = true;
      paint(acc);
      raf = requestAnimationFrame(frame);
    };

    const io = new IntersectionObserver(
      ([entry]) => {
        onscreen = Boolean(entry?.isIntersecting);
        if (onscreen) start();
      },
      { threshold: 0.35 },
    );
    io.observe(stage);

    const hero = stage.closest<HTMLElement>(".hero");
    const onMove = (event: PointerEvent) => {
      if (!hero) return;
      const box = hero.getBoundingClientRect();
      const px = (event.clientX - box.left) / box.width - 0.5;
      const py = (event.clientY - box.top) / box.height - 0.5;
      stage.style.setProperty("--tilt-y", `${px * -14}deg`);
      stage.style.setProperty("--tilt-x", `${py * -8}deg`);
    };
    const onLeave = () => {
      stage.style.removeProperty("--tilt-y");
      stage.style.removeProperty("--tilt-x");
    };
    if (fine && !reduce && hero) {
      hero.addEventListener("pointermove", onMove);
      hero.addEventListener("pointerleave", onLeave);
    }

    return () => {
      stopped = true;
      io.disconnect();
      cancelAnimationFrame(raf);
      hero?.removeEventListener("pointermove", onMove);
      hero?.removeEventListener("pointerleave", onLeave);
    };
  }, []);

  useEffect(() => {
    const thread = threadRef.current;
    if (!thread) return;
    thread.scrollTo({ top: thread.scrollHeight, behavior: motion ? "smooth" : "auto" });
  }, [motion, view.lead, view.ai1, view.quick, view.in2, view.ai2, view.system]);

  const in1 = msgs[0] as [string, string, string];
  const ai1 = msgs[1] as [string, string, string, string];
  const quick = msgs[2] as [string, string[]];
  const in2 = msgs[3] as [string, string, string];
  const ai2 = msgs[4] as [string, string, string, string];
  const sys = msgs[5] as [string, string];

  return (
    <div className="stage" aria-hidden="true" ref={stageRef}>
      <div className="device">
        <div className="iphone">
          <span className="iphone-btn iphone-action" />
          <span className="iphone-btn iphone-vol" />
          <span className="iphone-btn iphone-power" />
          <div className="iphone-shell">
            <div className="iphone-screen" lang={locale}>
              <div className="iphone-status">
                <time>21:14</time>
                <span className="island" aria-hidden="true">
                  <i />
                </span>
                <span className="iphone-sys">
                  <Signal />
                  <Wifi />
                  <Battery />
                </span>
              </div>
              <header className="wa-head">
                <Chevron />
                <span className="wa-avatar" aria-hidden="true">
                  PC
                </span>
                <div className="wa-who">
                  <b>
                    {text(phone.name)}
                    <Verified />
                  </b>
                  <small>
                    <span className="wa-online">{view.typing && motion ? TYPING[locale] : ONLINE[locale]}</span>
                    <span className="wa-demo">{text(phone.status)}</span>
                  </small>
                </div>
                <Video />
                <Call />
              </header>
              <div className="sb-thread wa-thread" ref={threadRef}>
                <p className="wa-lock">{LOCK[locale]}</p>
                <p className="wa-date">{TODAY[locale]}</p>
                <div className={`sb-bubble sb-bubble--in ${held(view.lead)}`}>
                  <Rich html={in1[1]} />
                  <div className="sb-bubble__meta">
                    <time>{in1[2]}</time>
                  </div>
                </div>
                <div className="bubble-slot bubble-slot--ai">
                  {motion && view.typing && view.lead && !view.ai1 ? (
                    <span className="typing-pill">
                      <i />
                      <i />
                      <i />
                    </span>
                  ) : null}
                  <div className={`sb-bubble sb-bubble--ai ${held(view.ai1)}`}>
                    <div className="sb-bubble__label">{ai1[1]}</div>
                    <p className="wa-bi" lang="ar" dir="rtl">
                      <Rich html={replyAr} />
                    </p>
                    <p className="wa-bi" lang="en" dir="ltr">
                      <Rich html={replyEn} />
                    </p>
                    <div className="sb-bubble__meta">
                      <time>{ai1[3]}</time>
                      <Ticks on={view.tick1} />
                    </div>
                  </div>
                </div>
                <div className={`wa-replies ${held(view.quick)}`}>
                  {quick[1].map((label, index) => (
                    <span className={view.in2 && index === 0 ? "is-tapped" : undefined} key={label}>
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
                      <Ticks on={view.tick2} />
                    </div>
                  </div>
                </div>
                <div className={`wa-handoff ${held(view.system)}`}>{sys[1]}</div>
              </div>
              <div className="wa-compose">
                <span className="wa-field">
                  <Emoji />
                  <span>{COMPOSE[locale]}</span>
                  <Attach />
                  <Camera />
                </span>
                <span className="wa-mic">
                  <Mic />
                </span>
              </div>
              <span className="home-bar" />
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
        <span className="sla sla-live">
          <i />
          4:12
        </span>
      </div>
      </div>
    </div>
  );
}

function Ticks({ on }: { on: boolean }) {
  return (
    <svg className={`wa-ticks${on ? " is-read tick-on" : ""}`} viewBox="0 0 16 11" aria-hidden="true">
      <path d="M11.1 1.2 5.4 7.6 3.2 5.3l-.9.9 3.1 3.2 6.6-7.3-.9-.9Z" />
      <path d="M15.1 1.2 9.4 7.6l-.7-.7-.9.9.7.8.9.9 6.6-7.3-.9-.9Z" />
    </svg>
  );
}

function Chevron() {
  return (
    <svg className="wa-ico" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M14.5 5.5 8 12l6.5 6.5" />
    </svg>
  );
}

function Verified() {
  return (
    <svg className="wa-badge" viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="8" cy="8" r="7" />
      <path d="M4.8 8.2 7 10.3l4.2-4.6" />
    </svg>
  );
}

function Video() {
  return (
    <svg className="wa-ico" viewBox="0 0 24 24" aria-hidden="true">
      <rect x="3" y="7" width="12" height="10" rx="2" />
      <path d="M15 10.5 21 7.5v9l-6-3v-3Z" />
    </svg>
  );
}

function Call() {
  return (
    <svg className="wa-ico" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M8 4.5h2.2l1.2 3-1.6 1a12 12 0 0 0 5.5 5.5l1-1.6 3 1.2V16a2 2 0 0 1-2.2 2A14.5 14.5 0 0 1 6 6.7 2 2 0 0 1 8 4.5Z" />
    </svg>
  );
}

function Emoji() {
  return (
    <svg className="wa-ico" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="8" />
      <path d="M9 10h.01M15 10h.01M8.8 14.2a4 4 0 0 0 6.4 0" />
    </svg>
  );
}

function Attach() {
  return (
    <svg className="wa-ico" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M8 12.5 14.2 6a3 3 0 0 1 4.3 4.2l-8 8.2a4.2 4.2 0 0 1-6-6l7.4-7.5" />
    </svg>
  );
}

function Camera() {
  return (
    <svg className="wa-ico" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 8.5h3l1.4-2h7.2L17 8.5h3v9H4v-9Z" />
      <circle cx="12" cy="13" r="2.4" />
    </svg>
  );
}

function Mic() {
  return (
    <svg className="wa-ico" viewBox="0 0 24 24" aria-hidden="true">
      <rect x="9" y="3.5" width="6" height="10" rx="3" />
      <path d="M7 11a5 5 0 0 0 10 0M12 16v4.5M9 20.5h6" />
    </svg>
  );
}

function Signal() {
  return (
    <svg className="iphone-glyph" viewBox="0 0 16 12" aria-hidden="true">
      <rect x="0" y="8" width="2.4" height="4" rx="0.4" />
      <rect x="4" y="5.5" width="2.4" height="6.5" rx="0.4" />
      <rect x="8" y="3" width="2.4" height="9" rx="0.4" />
      <rect x="12" y="0.5" width="2.4" height="11.5" rx="0.4" />
    </svg>
  );
}

function Wifi() {
  return (
    <svg className="iphone-glyph" viewBox="0 0 16 12" aria-hidden="true">
      <path d="M1 4.2c4-3.6 10-3.6 14 0M3.4 6.8c2.6-2.3 6.6-2.3 9.2 0M6 9.2c1.2-1 2.8-1 4 0" />
      <circle cx="8" cy="11" r="0.9" fill="currentColor" stroke="none" />
    </svg>
  );
}

function Battery() {
  return (
    <svg className="iphone-glyph iphone-battery" viewBox="0 0 26 12" aria-hidden="true">
      <rect x="0.6" y="0.6" width="21" height="10.8" rx="2.2" />
      <rect x="2.2" y="2.2" width="16" height="7.6" rx="1" fill="currentColor" stroke="none" />
      <path d="M23 4.2h1.2A1 1 0 0 1 25.2 5v2a1 1 0 0 1-1 1H23" />
    </svg>
  );
}
