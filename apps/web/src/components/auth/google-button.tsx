"use client";

import { useState } from "react";
import { usePrefs } from "@/components/preferences";
import { authErrorCode } from "@/lib/account";
import { copy } from "@/lib/i18n";
import { cn } from "@/lib/utils";

function GoogleMark() {
  return (
    <svg aria-hidden="true" viewBox="0 0 48 48" className="size-5 shrink-0">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

/** Starts the Google code flow. Turnstile is not rendered and not waited on. */
export function GoogleButton({
  className,
  requireTerms = false,
  accepted = true,
  invite,
  onTermsRequired,
}: {
  className?: string;
  requireTerms?: boolean;
  accepted?: boolean;
  invite?: string;
  onTermsRequired?: () => void;
}) {
  const { locale } = usePrefs();
  const t = copy(locale);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function start() {
    if (busy) return;
    if (requireTerms && !accepted) {
      onTermsRequired?.();
      return;
    }
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/auth/google", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ termsAccepted: requireTerms && accepted, ...(invite ? { invite } : {}) }),
      });
      const payload = (await response.json().catch(() => ({}))) as { url?: unknown };
      if (!response.ok || typeof payload.url !== "string") {
        const code = authErrorCode(response.status, payload);
        setError(t.authErrors[code === "generic" ? "google_failed" : code]);
        setBusy(false);
        return;
      }
      window.location.assign(payload.url);
    } catch {
      setError(t.authErrors.google_failed);
      setBusy(false);
    }
  }

  return (
    <div className={className}>
      <button
        type="button"
        onClick={() => void start()}
        disabled={busy}
        className={cn(
          "flex h-10 w-full items-center justify-center gap-2 rounded-md border border-border bg-surface px-4 text-sm font-medium text-text transition-colors hover:bg-surface-sunken disabled:opacity-60",
        )}
      >
        <GoogleMark />
        {busy ? t.sending : t.googleContinue}
      </button>
      {error ? (
        <p role="alert" className="mt-2 text-sm text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function GoogleSignIn({
  className,
  requireTerms = false,
  accepted = true,
  invite,
  onTermsRequired,
}: {
  className?: string;
  requireTerms?: boolean;
  accepted?: boolean;
  invite?: string;
  onTermsRequired?: () => void;
}) {
  return (
    <GoogleButton
      className={className}
      requireTerms={requireTerms}
      accepted={accepted}
      invite={invite}
      onTermsRequired={onTermsRequired}
    />
  );
}

export function OrDivider() {
  const { locale } = usePrefs();
  return (
    <div className="my-3 flex items-center gap-3 text-xs uppercase tracking-wide text-text-muted">
      <span className="h-px flex-1 bg-border" />
      {copy(locale).orDivider}
      <span className="h-px flex-1 bg-border" />
    </div>
  );
}
