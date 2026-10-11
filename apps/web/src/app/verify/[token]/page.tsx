"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { AuthPanel } from "@/components/auth/auth-panel";
import { usePrefs } from "@/components/preferences";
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
    <AuthPanel title={t.verifyTitle} lede={t.verifyLede}>
      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
      <button type="button" onClick={() => void confirm()} className={cn(btnPrimary, "mt-3 h-10 w-full")} disabled={busy} aria-busy={busy}>
        {busy ? t.sending : t.verifySubmit}
      </button>
      {error ? (
        <p className="mt-3 text-center text-[13px]">
          <Link href="/signup/check-email" className="text-text-muted hover:text-text">
            {t.checkEmailResend}
          </Link>
        </p>
      ) : null}
    </AuthPanel>
  );
}
