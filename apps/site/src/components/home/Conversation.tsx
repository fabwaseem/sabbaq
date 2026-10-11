"use client";

import { useState } from "react";
import { slot } from "@/lib/deck";
import type { Locale } from "@/lib/config";

export function Conversation({ locale }: { locale: Locale }) {
  const [mode, setMode] = useState<Locale>(locale);
  const bubbles = [1, 2, 3, 4, 5].map((n) => slot(mode, `home.s03.mock.b${n}`));
  return (
    <div className={`chat ${mode === "ar" ? "is-ar" : ""}`} dir={mode === "ar" ? "rtl" : "ltr"}>
      <div className="chat-bar">
        <p>{slot(mode, "home.s03.mock.label")}</p>
        <div className="seg" role="group" aria-label={locale === "ar" ? "لغة العينة" : "Sample language"}>
          <button type="button" aria-pressed={mode === "en"} onClick={() => setMode("en")}>
            English
          </button>
          <button type="button" aria-pressed={mode === "ar"} onClick={() => setMode("ar")}>
            العربية
          </button>
        </div>
      </div>
      <p className="chat-head">{slot(mode, "home.s03.mock.header")}</p>
      <div className="thread" aria-label={slot(mode, "home.s03.mock.transcript")}>
        {bubbles.map((text, index) => (
          <p key={text} className={index % 2 === 1 ? "bubble out" : "bubble"}>
            {text}
          </p>
        ))}
      </div>
    </div>
  );
}
