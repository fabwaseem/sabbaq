"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AuthPanel } from "@/components/auth-panel";
import { usePrefs } from "@/components/preferences";
import { PrefsToggle } from "@/components/prefs-toggle";
import { useTurnstile } from "@/components/turnstile";
import { btnGhost, inputClass, labelClass } from "@/components/ui";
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
    if (human.required && !human.token) {
      setError(t.authErrors.captcha_failed);
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/verify-resend", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: email.trim(), locale, turnstileToken: human.token }),
      });
      human.reset();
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
      setBusy(false);
    }
  }

  return (
    <AuthPanel title={t.checkEmailTitle} lede={t.checkEmailLede} corner={<PrefsToggle />}>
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
      <form onSubmit={(event) => void resend(event)} className="mt-4">
        {remembered ? null : (
          <>
            <label className={labelClass} htmlFor="email">
              {t.email}
            </label>
            <input
              id="email"
              type="email"
              dir="ltr"
              autoComplete="username"
              required
              maxLength={200}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className={cn(inputClass, "mt-2")}
            />
          </>
        )}
        {human.element}
        {error ? (
          <p role="alert" className="mt-3 text-sm text-danger">
            {error}
          </p>
        ) : null}
        {notice ? (
          <p role="status" className="mt-3 text-sm">
            {notice}
          </p>
        ) : null}
        <button type="submit" className={cn(btnGhost, "mt-4 h-11 w-full border border-border")} disabled={busy}>
          {busy ? t.sending : t.checkEmailResend}
        </button>
        <p className="mt-4 text-center text-sm">
          <Link href="/login" className="text-text-muted hover:text-text">
            {t.signupHaveAccount}
          </Link>
        </p>
      </form>
    </AuthPanel>
  );
}
