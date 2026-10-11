"use client";

import { useState } from "react";
import Link from "next/link";
import { AuthField, AuthPanel } from "@/components/auth/auth-panel";
import { usePrefs } from "@/components/preferences";
import { takeTurnstileToken, useTurnstile } from "@/components/auth/turnstile";
import { btnPrimary, inputClass } from "@/components/ui";
import { authErrorCode } from "@/lib/account";
import { copy } from "@/lib/i18n";
import { verifyPath } from "@/lib/signup-memory";
import { cn } from "@/lib/utils";

/** Local dev without mail hands the link back; keep only a path on this app. */
function devPath(link: unknown): string | null {
  if (typeof link !== "string") return null;
  const magic = /\/magic\/([A-Za-z0-9_-]{1,128})$/.exec(link.trim());
  return magic ? `/magic/${magic[1]}` : verifyPath(link);
}

export default function MagicRequestPage() {
  const { locale } = usePrefs();
  const t = copy(locale);
  const [email, setEmail] = useState("");
  const [notice, setNotice] = useState("");
  const [devLink, setDevLink] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const human = useTurnstile("magic", locale);

  async function submit(event: React.FormEvent) {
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
      const response = await fetch("/api/magic", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: email.trim(), locale, turnstileToken: taken.token }),
      });
      const payload = (await response.json().catch(() => ({}))) as { link?: unknown };
      if (!response.ok) {
        setError(t.authErrors[authErrorCode(response.status, payload)]);
        return;
      }
      setDevLink(devPath(payload.link));
      setNotice(t.magicSent);
    } catch {
      setError(t.authErrors.generic);
    } finally {
      human.reset();
      setBusy(false);
    }
  }

  return (
    <AuthPanel title={t.magicTitle} lede={t.magicLede}>
      <form onSubmit={(event) => void submit(event)} className="space-y-3">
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
        {devLink ? (
          <p className="mt-3 rounded-md bg-surface-sunken px-3 py-2 text-sm">
            {t.devLink}{" "}
            <a href={devLink} className="break-all font-medium underline" dir="ltr">
              {devLink}
            </a>
          </p>
        ) : null}
        <button type="submit" className={cn(btnPrimary, "h-10 w-full")} disabled={busy} aria-busy={busy}>
          {busy ? t.sending : t.magicSubmit}
        </button>
        <p className="text-center text-[13px]">
          <Link href="/login" className="text-text-muted hover:text-text">
            {t.magicBack}
          </Link>
        </p>
      </form>
    </AuthPanel>
  );
}
