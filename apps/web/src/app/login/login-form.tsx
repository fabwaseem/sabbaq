"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { authErrorCode, type AuthErrorCode } from "@/lib/account";
import { AuthField, AuthPanel } from "@/components/auth/auth-panel";
import { GoogleSignIn, OrDivider } from "@/components/auth/google-button";
import { PasswordField } from "@/components/auth/password-field";
import { takeTurnstileToken, useTurnstile } from "@/components/auth/turnstile";
import { copy } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { usePrefs } from "@/components/preferences";
import { useProductMode } from "@/components/product-mode";
import { btnPrimary, inputClass } from "@/components/ui";

export function LoginForm({
  brokerageName,
  notice,
  google = false,
  initialError = null,
}: {
  brokerageName: string;
  notice?: "enter-expired";
  google?: boolean;
  initialError?: AuthErrorCode | null;
}) {
  const router = useRouter();
  const { locale } = usePrefs();
  const productMode = useProductMode();
  const t = copy(locale);
  const [password, setPassword] = useState("");
  const [email, setEmail] = useState("");
  const [error, setError] = useState(initialError ? t.authErrors[initialError] : "");
  const [needsCaptcha, setNeedsCaptcha] = useState(false);
  const [busy, setBusy] = useState(false);
  const human = useTurnstile("login", locale, { active: needsCaptcha });
  const product = brokerageName === "Sabbaq";

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError("");
    setBusy(true);
    let token = "";
    if (needsCaptcha) {
      const taken = await takeTurnstileToken(human);
      if (!taken.ok) {
        setError(t.captchaRetry);
        setBusy(false);
        return;
      }
      token = taken.token;
    }
    let response: Response;
    try {
      response = await fetch("/api/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(email.trim() ? { email: email.trim(), password, turnstileToken: token } : { password }),
      });
    } catch {
      if (needsCaptcha) human.reset();
      setError(t.authErrors.generic);
      setBusy(false);
      return;
    }
    if (needsCaptcha) human.reset();
    setBusy(false);
    const payload = (await response.json().catch(() => ({}))) as { error?: string; code?: string; captchaRequired?: boolean };
    if (payload.captchaRequired === true || payload.code === "captcha_required") setNeedsCaptcha(true);
    if (!response.ok) {
      const code = authErrorCode(response.status, payload);
      setError(
        code === "email_unverified" || code === "rate_limited" || code === "captcha_required"
          ? t.authErrors[code]
          : response.status === 401 || code === "generic"
            ? t.badPassword
            : t.authErrors[code],
      );
      return;
    }
    router.push(productMode ? "/" : "/simulator");
    router.refresh();
  }

  return (
    <AuthPanel title={t.account.signInTitle}>
      <form onSubmit={(event) => void submit(event)} className="space-y-3">
        {notice === "enter-expired" ? (
          <p role="alert" className="rounded-md bg-surface-sunken px-3 py-2 text-sm text-danger">
            {t.enterExpired}
          </p>
        ) : null}
        {!product ? (
          <p lang={/[A-Za-z]/.test(brokerageName) ? "en" : "ar"} className="text-sm font-medium">
            {brokerageName}
          </p>
        ) : null}
        {productMode && google ? (
          <>
            <GoogleSignIn />
            <OrDivider />
          </>
        ) : null}
        {productMode ? (
          <AuthField id="email" label={t.account.email}>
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
        ) : (
          <details className="text-sm text-text-muted">
            <summary className="cursor-pointer">{t.account.workspaceAccount}</summary>
            <AuthField id="email" label={t.account.email}>
              <input
                id="email"
                type="email"
                dir="ltr"
                autoComplete="username"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                className={cn(inputClass, "h-10")}
              />
            </AuthField>
          </details>
        )}
        <PasswordField id="password" label={t.password} value={password} onChange={setPassword} autoComplete="current-password" autoFocus error={error} />
        {human.slot}
        <button type="submit" className={cn(btnPrimary, "h-10 w-full whitespace-nowrap")} disabled={busy} aria-busy={busy}>
          {busy ? t.sending : t.openDesk}
        </button>
        {productMode ? (
          <>
            <p className="flex flex-wrap items-center justify-center gap-x-3 text-[13px] text-text-muted">
              <Link href="/forgot" className="hover:text-text">
                {t.account.forgotLink}
              </Link>
              <span aria-hidden="true">·</span>
              <Link href="/magic" className="hover:text-text">
                {t.magicLink}
              </Link>
            </p>
            <p className="text-center text-[13px]">
              <Link href={`/signup?locale=${locale}`} className="text-text-muted hover:text-text hover:underline">
                {t.signupLink}
              </Link>
            </p>
          </>
        ) : null}
      </form>
    </AuthPanel>
  );
}
