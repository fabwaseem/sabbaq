"use client";

import { useEffect, useState } from "react";
import { AppLink } from "./AppLink";
import { configureGa, CONSENT_KEY, readConsent, updateConsent, type ConsentChoice } from "@/lib/analytics";
import type { Locale } from "@/lib/config";

const COPY = {
  en: {
    region: "Cookie consent",
    text: "Google Analytics uses cookies, and only if you accept.",
    privacy: "Privacy policy",
    decline: "Decline",
    accept: "Accept",
  },
  ar: {
    region: "موافقة ملفات تعريف الارتباط",
    text: "يستخدم Google Analytics ملفات تعريف الارتباط، وذلك فقط إذا قبلتم.",
    privacy: "سياسة الخصوصية",
    decline: "ارفضوا",
    accept: "اقبلوا",
  },
} as const;

export function ConsentBar({ locale, measurementId }: { locale: Locale; measurementId: string }) {
  const copy = COPY[locale];
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let stored: string | null = null;
    try {
      stored = localStorage.getItem(CONSENT_KEY);
    } catch {
      stored = null;
    }
    const frame = requestAnimationFrame(() => {
      if (!readConsent(stored)) setOpen(true);
    });
    const reopen = () => setOpen(true);
    window.addEventListener("sabbaq:cookie-settings", reopen);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("sabbaq:cookie-settings", reopen);
    };
  }, []);

  function choose(choice: ConsentChoice) {
    updateConsent(choice);
    if (choice === "granted") configureGa(measurementId);
    setOpen(false);
  }

  if (!open) return null;

  return (
    <div className="consent" role="region" aria-label={copy.region}>
      <p>
        {copy.text} <AppLink href={`/${locale}/privacy`}>{copy.privacy}</AppLink>
      </p>
      <div className="consent-actions">
        <button type="button" className="btn btn-ghost" onClick={() => choose("denied")}>
          {copy.decline}
        </button>
        <button type="button" className="btn btn-forest" onClick={() => choose("granted")}>
          {copy.accept}
        </button>
      </div>
    </div>
  );
}
