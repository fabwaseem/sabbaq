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
    if (human.required && !human.token) {
      setError("captcha_failed");
      return;
    }
    setBusy(true);
    setError(null);
    setSent(false);
    let response: Response;
    try {
      response = await fetch("/api/forgot", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, turnstileToken: human.token }),
      });
    } catch {
      setError("failed");
      return;
    } finally {
      setBusy(false);
      human.reset();
    }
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
      <form onSubmit={(event) => void submit(event)}>
        <label className={labelClass} htmlFor="email">
          {a.email}
        </label>
        <input
          id="email"
          type="email"
          dir="ltr"
          autoComplete="username"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          className={cn(inputClass, "mt-2")}
        />
        {human.element}
        {error ? (
          <p role="alert" className="mt-2 text-sm text-danger">
            {error === "failed" ? a.forgotFailed : t.authErrors[error]}
          </p>
        ) : null}
        {sent ? (
          <p role="status" className="mt-2 text-sm">
            {a.forgotSent}
          </p>
        ) : null}
        <button type="submit" className={cn(btnPrimary, "mt-5 h-11 w-full")} disabled={busy}>
          {busy ? a.forgotSending : a.forgotSubmit}
        </button>
        <p className="mt-4 text-center text-sm">
          <Link href="/login" className="text-text-muted hover:text-text">
            {a.backToSignIn}
          </Link>
        </p>
      </form>
    </AuthPanel>
  );
}
