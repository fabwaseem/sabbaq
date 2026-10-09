"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { AuthPanel } from "@/components/auth-panel";
import { usePrefs } from "@/components/preferences";
import { PrefsToggle } from "@/components/prefs-toggle";
import { btnPrimary } from "@/components/ui";
import { authErrorCode } from "@/lib/account";
import { copy } from "@/lib/i18n";
import { forgetSignup } from "@/lib/signup-memory";
import { cn } from "@/lib/utils";

/** A button, not an auto-POST, so mail scanners that open the link cannot spend the token. */
export default function VerifyPage() {
  const params = useParams<{ token: string }>();
  const router = useRouter();
  const { locale } = usePrefs();
  const t = copy(locale);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function confirm() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/verify", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token: params.token }),
      });
      const payload = (await response.json().catch(() => ({}))) as { next?: unknown };
      if (!response.ok) {
        const code = authErrorCode(response.status, payload);
        setError(code === "rate_limited" || code === "generic" ? t.authErrors[code] : t.verifyBad);
        return;
      }
      forgetSignup();
      router.replace(payload.next === "/" ? "/" : "/welcome");
      router.refresh();
    } catch {
      setError(t.authErrors.generic);
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthPanel title={t.verifyTitle} lede={t.verifyLede} corner={<PrefsToggle />}>
      {error ? (
        <p role="alert" className="mt-4 text-sm text-danger">
          {error}
        </p>
      ) : null}
      <button type="button" onClick={() => void confirm()} className={cn(btnPrimary, "mt-5 h-11 w-full")} disabled={busy}>
        {busy ? t.sending : t.verifySubmit}
      </button>
      {error ? (
        <p className="mt-4 text-center text-sm">
          <Link href="/signup/check-email" className="text-text-muted hover:text-text">
            {t.checkEmailResend}
          </Link>
        </p>
      ) : null}
    </AuthPanel>
  );
}
