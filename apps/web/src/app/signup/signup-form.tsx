"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AuthPanel } from "@/components/auth-panel";
import { usePrefs } from "@/components/preferences";
import { PrefsToggle } from "@/components/prefs-toggle";
import { useTurnstile } from "@/components/turnstile";
import { GoogleButton, OrDivider } from "@/components/google-button";
import { btnPrimary, inputClass, labelClass } from "@/components/ui";
import { authErrorCode } from "@/lib/account";
import { copy } from "@/lib/i18n";
import { rememberSignup } from "@/lib/signup-memory";
import { cn } from "@/lib/utils";

export function SignupClosed({
  requestedLocale,
  bookingUrl,
}: {
  requestedLocale: "en" | "ar" | null;
  bookingUrl: string | null;
}) {
  const { locale, setLocale } = usePrefs();
  const t = copy(locale);
  const applied = useRef(false);

  useEffect(() => {
    if (applied.current) return;
    applied.current = true;
    if (requestedLocale && requestedLocale !== locale) setLocale(requestedLocale);
  }, [requestedLocale, locale, setLocale]);

  return (
    <AuthPanel title={t.signupTitle} lede={t.signupLede} corner={<PrefsToggle />}>
      <p className="mt-4 text-sm text-text">
        {bookingUrl ? (
          <>
            {t.signupClosedBefore}
            <a href={bookingUrl} className="text-text underline">
              {t.signupClosedLink}
            </a>
          </>
        ) : (
          `${t.signupClosedBefore}${t.signupClosedLink}`
        )}
      </p>
    </AuthPanel>
  );
}

export function SignupForm({ requestedLocale, google = false }: { requestedLocale: "en" | "ar" | null; google?: boolean }) {
  const router = useRouter();
  const { locale, setLocale } = usePrefs();
  const t = copy(locale);
  const applied = useRef(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const human = useTurnstile("signup", locale);

  useEffect(() => {
    if (applied.current) return;
    applied.current = true;
    if (requestedLocale && requestedLocale !== locale) setLocale(requestedLocale);
  }, [requestedLocale, locale, setLocale]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (human.required && !human.token) {
      setError(t.authErrors.captcha_failed);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/signup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: email.trim(), password, locale, turnstileToken: human.token }),
      });
      human.reset();
      const payload = (await response.json().catch(() => ({}))) as { link?: unknown };
      if (!response.ok) {
        setError(t.authErrors[authErrorCode(response.status, payload)]);
        return;
      }
      rememberSignup({ email: email.trim().toLowerCase(), link: typeof payload.link === "string" ? payload.link : null });
      router.push("/signup/check-email");
    } catch {
      setError(t.authErrors.generic);
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthPanel title={t.signupTitle} lede={t.signupLede} corner={<PrefsToggle />}>
      <form onSubmit={(event) => void submit(event)} noValidate>
        {google ? (
          <>
            <GoogleButton human={human} className="mt-4" />
            <OrDivider />
          </>
        ) : null}
        <label className={cn(labelClass, google ? "mt-0" : "mt-4")} htmlFor="email">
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
        <label className={cn(labelClass, "mt-4")} htmlFor="password">
          {t.password}
        </label>
        <input
          id="password"
          type="password"
          dir="ltr"
          autoComplete="new-password"
          required
          minLength={8}
          maxLength={200}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          aria-describedby="password-hint"
          className={cn(inputClass, "mt-2")}
        />
        <p id="password-hint" className="mt-1.5 text-xs text-text-muted">
          {t.passwordHint}
        </p>
        {human.element}
        {error ? (
          <p role="alert" className="mt-3 text-sm text-danger">
            {error}
          </p>
        ) : null}
        <button type="submit" className={cn(btnPrimary, "mt-5 h-11 w-full")} disabled={busy}>
          {busy ? t.sending : t.signupSubmit}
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
