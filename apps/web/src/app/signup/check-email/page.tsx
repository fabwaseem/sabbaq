"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AuthField, AuthPanel } from "@/components/auth/auth-panel";
import { usePrefs } from "@/components/preferences";
import { takeTurnstileToken, useTurnstile } from "@/components/auth/turnstile";
import { btnSecondary, inputClass } from "@/components/ui";
import { authErrorCode } from "@/lib/account";
import { copy } from "@/lib/i18n";
import { recallSignup, rememberSignup, verifyPath } from "@/lib/signup-memory";
import { cn } from "@/lib/utils";

export default function CheckEmailPage() {
  const { locale } = usePrefs();
  const t = copy(locale);
  const [email, setEmail] = useState("");
  const [remembered, setRemembered] = useState(false);
  const [devLink, setDevLink] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const human = useTurnstile("resend", locale);

  useEffect(() => {
    const memory = recallSignup();
    if (!memory) return;
    setEmail(memory.email);
    setRemembered(true);
    setDevLink(memory.link);
  }, []);

  async function resend(event: React.FormEvent) {
    event.preventDefault();
    if (busy || !email.trim()) return;
    setBusy(true);
    setError("");
    setNotice("");
    const taken = await takeTurnstileToken(human);
    if (!taken.ok) {
      setError(t.captchaRetry);
      setBusy(false);
      return;
    }
    try {
      const response = await fetch("/api/verify-resend", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: email.trim(), locale, turnstileToken: taken.token }),
      });
      const payload = (await response.json().catch(() => ({}))) as { link?: unknown };
      if (!response.ok) {
        setError(t.authErrors[authErrorCode(response.status, payload)]);
        return;
      }
      const link = typeof payload.link === "string" ? verifyPath(payload.link) : null;
      rememberSignup({ email: email.trim().toLowerCase(), link });
      setDevLink(link);
      setNotice(t.checkEmailResent);
    } catch {
      setError(t.authErrors.generic);
    } finally {
      human.reset();
      setBusy(false);
    }
  }

  return (
    <AuthPanel title={t.checkEmailTitle} lede={t.checkEmailLede}>
      {remembered ? (
        <p className="mt-2 text-center text-sm font-medium">
          <bdi dir="ltr">{email}</bdi>
        </p>
      ) : null}
      {devLink ? (
        <p className="mt-4 rounded-md bg-surface-sunken px-3 py-2 text-sm">
          {t.devLink}{" "}
          <a href={devLink} className="break-all font-medium underline" dir="ltr">
            {devLink}
          </a>
        </p>
      ) : null}
      <form onSubmit={(event) => void resend(event)} className="space-y-3">
        {remembered ? null : (
          <AuthField id="email" label={t.email}>
            <input
              id="email"
              type="email"
              dir="ltr"
              autoComplete="username"
              required
              maxLength={200}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className={cn(inputClass, "h-10")}
            />
          </AuthField>
        )}
        {human.slot}
        {error ? (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        ) : null}
        {notice ? (
          <p role="status" className="text-sm">
            {notice}
          </p>
        ) : null}
        <button type="submit" className={cn(btnSecondary, "h-10 w-full")} disabled={busy} aria-busy={busy}>
          {busy ? t.sending : t.checkEmailResend}
        </button>
        <p className="text-center text-[13px]">
          <Link href="/login" className="text-text-muted hover:text-text">
            {t.signupHaveAccount}
          </Link>
        </p>
      </form>
    </AuthPanel>
  );
}
