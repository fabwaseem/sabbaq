"use client";

import { useState } from "react";
import Link from "next/link";
import { AuthField, AuthPanel } from "@/components/auth/auth-panel";
import { usePrefs } from "@/components/preferences";
import { takeTurnstileToken, useTurnstile } from "@/components/auth/turnstile";
import { btnPrimary, inputClass } from "@/components/ui";
import { authErrorCode } from "@/lib/account";
import { copy } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export default function ForgotPage() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<"failed" | "captcha_failed" | "rate_limited" | null>(null);
  const [busy, setBusy] = useState(false);
  const { locale } = usePrefs();
  const t = copy(locale);
  const a = t.account;
  const human = useTurnstile("forgot", locale);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    setSent(false);
    const taken = await takeTurnstileToken(human);
    if (!taken.ok) {
      setError("captcha_failed");
      setBusy(false);
      return;
    }
    let response: Response;
    try {
      response = await fetch("/api/forgot", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, turnstileToken: taken.token }),
      });
    } catch {
      human.reset();
      setError("failed");
      setBusy(false);
      return;
    }
    human.reset();
    setBusy(false);
    if (!response.ok) {
      const payload = await response.json().catch(() => null);
      const code = authErrorCode(response.status, payload);
      setError(code === "captcha_failed" || code === "rate_limited" ? code : "failed");
      return;
    }
    setSent(true);
  }

  return (
    <AuthPanel title={a.forgotTitle} lede={a.forgotLede}>
      <form onSubmit={(event) => void submit(event)} className="space-y-3">
        <AuthField id="email" label={a.email}>
          <input
            id="email"
            type="email"
            dir="ltr"
            autoComplete="username"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            className={cn(inputClass, "h-10")}
          />
        </AuthField>
        {human.slot}
        {error ? (
          <p role="alert" className="text-sm text-danger">
            {error === "failed" ? a.forgotFailed : error === "captcha_failed" ? t.captchaRetry : t.authErrors[error]}
          </p>
        ) : null}
        {sent ? (
          <p role="status" className="text-sm">
            {a.forgotSent}
          </p>
        ) : null}
        <button type="submit" className={cn(btnPrimary, "h-10 w-full")} disabled={busy} aria-busy={busy}>
          {busy ? a.forgotSending : a.forgotSubmit}
        </button>
        <p className="text-center text-[13px]">
          <Link href="/login" className="text-text-muted hover:text-text">
            {a.backToSignIn}
          </Link>
        </p>
      </form>
    </AuthPanel>
  );
}
