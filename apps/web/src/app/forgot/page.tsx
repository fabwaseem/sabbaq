"use client";

import { useState } from "react";
import Link from "next/link";
import { AuthPanel } from "@/components/auth-panel";
import { usePrefs } from "@/components/preferences";
import { useTurnstile } from "@/components/turnstile";
import { btnPrimary, inputClass, labelClass } from "@/components/ui";
import { authErrorCode } from "@/lib/account";
import { copy } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export default function ForgotPage() {
  const [email, setEmail] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const { locale } = usePrefs();
  const human = useTurnstile("forgot", locale);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (human.required && !human.token) {
      setError(copy(locale).authErrors.captcha_failed);
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    let response: Response;
    try {
      response = await fetch("/api/forgot", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, turnstileToken: human.token }),
      });
    } catch {
      setError("Could not send a reset link.");
      return;
    } finally {
      setBusy(false);
      human.reset();
    }
    if (!response.ok) {
      const payload = await response.json().catch(() => null);
      const code = authErrorCode(response.status, payload);
      setError(code === "captcha_failed" || code === "rate_limited" ? copy(locale).authErrors[code] : "Could not send a reset link.");
      return;
    }
    setNotice("If that account exists, we sent a reset link. It works once and expires in an hour.");
  }

  return (
    <AuthPanel title="Reset password" lede="We'll email a one-time link.">
      <form onSubmit={(event) => void submit(event)}>
        <label className={labelClass} htmlFor="email">
          Email
        </label>
        <input id="email" type="email" autoComplete="username" required value={email} onChange={(event) => setEmail(event.target.value)} className={cn(inputClass, "mt-2")} />
        {human.element}
        {error ? <p className="mt-2 text-sm text-danger">{error}</p> : null}
        {notice ? <p className="mt-2 text-sm">{notice}</p> : null}
        <button type="submit" className={cn(btnPrimary, "mt-5 h-11 w-full")} disabled={busy}>
          {busy ? "Sending" : "Send reset link"}
        </button>
        <p className="mt-4 text-center text-sm">
          <Link href="/login" className="text-text-muted hover:text-text">
            Back to sign in
          </Link>
        </p>
      </form>
    </AuthPanel>
  );
}
