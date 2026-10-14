"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AuthField, AuthPanel } from "@/components/auth/auth-panel";
import { usePrefs } from "@/components/preferences";
import { PasswordField } from "@/components/auth/password-field";
import { takeTurnstileToken, useTurnstile } from "@/components/auth/turnstile";
import { GoogleSignIn, OrDivider } from "@/components/auth/google-button";
import { btnPrimary, inputClass } from "@/components/ui";
import { authErrorCode, legalLinks } from "@/lib/account";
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
    <AuthPanel title={t.signupTitle} lede={t.signupLede}>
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

export function SignupForm({
  requestedLocale,
  google = false,
  noticeCode = null,
}: {
  requestedLocale: "en" | "ar" | null;
  google?: boolean;
  noticeCode?: "terms_required" | null;
}) {
  const router = useRouter();
  const { locale, setLocale } = usePrefs();
  const t = copy(locale);
  const applied = useRef(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [accepted, setAccepted] = useState(false);
  const [error, setError] = useState(noticeCode ? t.authErrors.terms_required : "");
  const [busy, setBusy] = useState(false);
  const termsRef = useRef<HTMLInputElement>(null);
  const human = useTurnstile("signup", locale);
  const termsMissing = error === t.authErrors.terms_required;

  function showTermsRequired() {
    setError(t.authErrors.terms_required);
    termsRef.current?.focus();
  }

  useEffect(() => {
    if (applied.current) return;
    applied.current = true;
    if (requestedLocale && requestedLocale !== locale) setLocale(requestedLocale);
  }, [requestedLocale, locale, setLocale]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!accepted) {
      showTermsRequired();
      return;
    }
    setBusy(true);
    setError("");
    const taken = await takeTurnstileToken(human);
    if (!taken.ok) {
      setError(t.captchaRetry);
      setBusy(false);
      return;
    }
    try {
      const response = await fetch("/api/signup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: email.trim(), password, locale, acceptTerms: true, turnstileToken: taken.token }),
      });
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
      human.reset();
      setBusy(false);
    }
  }

  return (
    <AuthPanel title={t.signupTitle} lede={t.signupLede}>
      <form onSubmit={(event) => void submit(event)} className="space-y-3" noValidate>
        {google ? (
          <>
            <GoogleSignIn requireTerms accepted={accepted} onTermsRequired={showTermsRequired} />
            <OrDivider />
          </>
        ) : null}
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
        <PasswordField
          id="password"
          label={t.password}
          value={password}
          onChange={setPassword}
          autoComplete="new-password"
          minLength={8}
          maxLength={200}
          hint={t.passwordHint}
        />
        <label className="flex items-start gap-2.5 text-sm">
          <input
            ref={termsRef}
            type="checkbox"
            name="acceptTerms"
            checked={accepted}
            onChange={(event) => setAccepted(event.target.checked)}
            className="mt-0.5 h-4 w-4 shrink-0"
            required
            aria-invalid={termsMissing || undefined}
            aria-describedby={termsMissing ? "signup-terms-error" : undefined}
          />
          <span>
            {t.signupConsentBefore}
            <a href={legalLinks(locale).terms} target="_blank" rel="noreferrer" className="underline">
              {t.signupConsentTerms}
            </a>
            {t.signupConsentAnd}
            <a href={legalLinks(locale).privacy} target="_blank" rel="noreferrer" className="underline">
              {t.signupConsentPrivacy}
            </a>
            {t.signupConsentAfter}
          </span>
        </label>
        {termsMissing ? (
          <p id="signup-terms-error" role="alert" className="text-sm text-danger">
            {error}
          </p>
        ) : null}
        {human.slot}
        {error && !termsMissing ? (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        ) : null}
        <button type="submit" className={cn(btnPrimary, "h-10 w-full")} disabled={busy} aria-busy={busy}>
          {busy ? t.sending : t.signupSubmit}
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
