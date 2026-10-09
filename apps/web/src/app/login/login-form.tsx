"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { authErrorCode, type AuthErrorCode } from "@/lib/account";
import { GoogleSignIn, OrDivider } from "@/components/google-button";
import { copy } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { usePrefs } from "@/components/preferences";
import { PrefsToggle } from "@/components/prefs-toggle";
import { StackedMark } from "@/components/logo";
import { useProductMode } from "@/components/product-mode";
import { btnPrimary, inputClass, labelClass } from "@/components/ui";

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
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    setBusy(true);
    const response = await fetch("/api/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(email.trim() ? { email: email.trim(), password } : { password }),
    });
    setBusy(false);
    if (!response.ok) {
      const payload = (await response.json().catch(() => ({}))) as { error?: string; code?: string };
      const code = authErrorCode(response.status, payload);
      setError(code === "email_unverified" || code === "rate_limited" ? t.authErrors[code] : payload.error || t.badPassword);
      return;
    }
    router.push(productMode ? "/" : "/simulator");
    router.refresh();
  }

  const product = brokerageName === "Sabbaq";

  return (
    <main className="relative grid min-h-screen place-items-center bg-bg px-4 py-10 text-text">
      <PrefsToggle />
      <form onSubmit={submit} className="w-full max-w-md overflow-hidden rounded-xl border border-border bg-surface shadow-lg">
        <div className="flex flex-col items-center px-8 pb-2 pt-10 text-center">
          <StackedMark />
          <p className="mt-6 text-[28px] font-semibold leading-9 tracking-tight" dir={locale === "ar" ? "rtl" : "ltr"}>
            {t.loginTagline}
          </p>
          <p className="mt-1 text-sm text-text-muted" lang={locale === "ar" ? "en" : "ar"} dir={locale === "ar" ? "ltr" : "rtl"}>
            {t.loginOther}
          </p>
          {!product ? (
            <p lang={/[A-Za-z]/.test(brokerageName) ? "en" : "ar"} className="mt-4 text-sm font-medium">
              {brokerageName}
            </p>
          ) : null}
          <p className="mt-3 text-sm text-text-muted">{t.loginBody}</p>
        </div>
        <div className="px-8 pb-8">
          {notice === "enter-expired" ? (
            <p role="alert" className="mt-4 rounded-md bg-surface-sunken px-3 py-2 text-sm text-danger">
              {t.enterExpired}
            </p>
          ) : null}
          {productMode && google ? (
            <>
              <GoogleSignIn className="mt-6" />
              <OrDivider />
            </>
          ) : null}
          {productMode ? (
            <>
              <label className={cn(labelClass, google ? "mt-0" : "mt-6")} htmlFor="email">
                Email
              </label>
              <input id="email" type="email" autoComplete="username" required value={email} onChange={(event) => setEmail(event.target.value)} className={cn(inputClass, "mt-2")} />
            </>
          ) : (
            <details className="mt-6 text-sm text-text-muted">
              <summary className="cursor-pointer">Workspace account</summary>
              <label className={cn(labelClass, "mt-3")} htmlFor="email">
                Email
              </label>
              <input id="email" type="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} className={cn(inputClass, "mt-2")} />
            </details>
          )}
          <label className={cn(labelClass, "mt-4")} htmlFor="password">
            {t.password}
          </label>
          <input id="password" type="password" value={password} onChange={(event) => setPassword(event.target.value)} className={cn(inputClass, "mt-2")} autoFocus />
          {error ? <p className="mt-2 text-sm text-danger">{error}</p> : null}
          <button type="submit" className={cn(btnPrimary, "mt-5 h-11 w-full whitespace-nowrap")} disabled={busy}>
            {busy ? t.sending : t.openDesk}
          </button>
          {productMode ? (
            <>
              <p className="mt-4 flex flex-wrap justify-center gap-x-4 gap-y-1 text-center text-sm">
                <a href="/forgot" className="text-text-muted hover:text-text">
                  Forgot password?
                </a>
                <Link href="/magic" className="text-text-muted hover:text-text">
                  {t.magicLink}
                </Link>
              </p>
              <p className="mt-2 text-center text-sm">
                <Link href={`/signup?locale=${locale}`} className="font-medium text-text hover:underline">
                  {t.signupLink}
                </Link>
              </p>
            </>
          ) : null}
        </div>
        <img src="/brand/sadu-band_light.svg" alt="" className="sb-theme-light h-3 w-full object-cover sb-no-flip" />
        <img src="/brand/sadu-band_dark.svg" alt="" className="sb-theme-dark h-3 w-full object-cover sb-no-flip" />
      </form>
    </main>
  );
}
