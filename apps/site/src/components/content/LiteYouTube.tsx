"use client";

import Image from "next/image";
import { useEffect, useRef, useState, type RefObject } from "react";
import { Play } from "../Icons";
import { plain } from "./Rich";
import { track } from "@/lib/analytics";

const HOSTS = ["https://www.youtube-nocookie.com", "https://i.ytimg.com"];

function preconnect() {
  for (const href of HOSTS) {
    if (document.querySelector(`link[rel="preconnect"][href="${href}"]`)) continue;
    const link = document.createElement("link");
    link.rel = "preconnect";
    link.href = href;
    document.head.appendChild(link);
  }
}

export function LiteYouTube({
  videoId,
  locale = "en",
  title,
  caption,
  capsub,
  duration,
  alt,
  placeholder,
  playLabel,
}: {
  videoId: string | null;
  locale?: "en" | "ar";
  title: string;
  caption: string;
  capsub: string;
  duration: string;
  alt: string;
  placeholder: string;
  playLabel: string;
}) {
  const [playing, setPlaying] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);
  const root = useRef<HTMLButtonElement | HTMLDivElement>(null);
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    if (!document.documentElement.hasAttribute("data-motion")) {
      el.classList.add("is-in");
      return;
    }
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          el.classList.add("is-in");
          io.disconnect();
        }
      },
      { threshold: 0.2 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    if (playing) frame.current?.focus();
  }, [playing]);

  const poster = (
    <span className="shot">
      <Image
        src="/brand/demo-poster_rev5.webp"
        alt={alt}
        width={1920}
        height={1080}
        sizes="(max-width: 1240px) 100vw, 1200px"
        loading="lazy"
        fetchPriority="low"
      />
    </span>
  );
  const cap = (
    <span className="cap">
      <span>
        <b>{caption}</b>
        <small>{capsub}</small>
      </span>
      <span className="dur ltr">{duration}</span>
    </span>
  );

  if (!videoId) {
    return (
      <div className="player reveal-pending" ref={root as RefObject<HTMLDivElement>}>
        {poster}
        <span className="ph">{placeholder}</span>
        <span className="play">
          <Play />
        </span>
        {cap}
      </div>
    );
  }

  if (playing) {
    const hl = locale;
    return (
      <div className="player is-in">
        <iframe
          ref={frame}
          src={`https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1&rel=0&playsinline=1&hl=${hl}`}
          title={title}
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          referrerPolicy="strict-origin-when-cross-origin"
          allowFullScreen
          loading="lazy"
        />
      </div>
    );
  }

  return (
    <button
      type="button"
      className="player reveal-pending"
      ref={root as RefObject<HTMLButtonElement>}
      aria-label={plain(playLabel)}
      onPointerEnter={preconnect}
      onFocus={preconnect}
      onClick={() => {
        track("cta_watch_video", { section: "demo", locale });
        setPlaying(true);
      }}
    >
      {poster}
      <span className="play">
        <Play />
      </span>
      {cap}
    </button>
  );
}
