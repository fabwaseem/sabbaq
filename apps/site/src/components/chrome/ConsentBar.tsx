"use client";

import { useEffect, useRef, useState } from "react";
import { Container } from "../ui/primitives";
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
  const region = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [moveFocus, setMoveFocus] = useState(false);

  useEffect(() => {
    let stored: string | null = null;
    try {
      stored = localStorage.getItem(CONSENT_KEY);
    } catch {
      stored = null;
    }
    if (!readConsent(stored)) setOpen(true);
    const reopen = () => {
      setMoveFocus(true);
      setOpen(true);
    };
    window.addEventListener("sabbaq:cookie-settings", reopen);
    return () => window.removeEventListener("sabbaq:cookie-settings", reopen);
  }, []);

  useEffect(() => {
    if (open && moveFocus) region.current?.focus();
  }, [open, moveFocus]);

  function choose(choice: ConsentChoice) {
    updateConsent(choice);
    if (choice === "granted") configureGa(measurementId);
    setOpen(false);
  }

  if (!open) return null;

  return (
    <div className="sabbaq-consent-dock">
      <Container
        ref={region}
        id="cookie-consent"
        className="sabbaq-consent"
        role="region"
        aria-label={copy.region}
        tabIndex={-1}
      >
        <p>
          {copy.text}{" "}
          <AppLink href={`/${locale}/privacy`}>{copy.privacy}</AppLink>
        </p>
        <div className="acts">
          <button type="button" className="btn btn-ghost-dark btn-sm" onClick={() => choose("denied")}>
            {copy.decline}
          </button>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => choose("granted")}>
            {copy.accept}
          </button>
        </div>
      </Container>
    </div>
  );
}
