"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { AuthPanel } from "@/components/auth-panel";
import { usePrefs } from "@/components/preferences";
import { btnPrimary, inputClass, labelClass } from "@/components/ui";
import { authErrorCode } from "@/lib/account";
import { copy } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export default function AcceptInvitePage() {
  const params = useParams<{ token: string }>();
  const router = useRouter();
  const { locale } = usePrefs();
  const t = copy(locale);
  const a = t.account;
  const [password, setPassword] = useState("");
  const [error, setError] = useState<"weak_password" | "rate_limited" | "invite" | "generic" | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    let response: Response;
    try {
      response = await fetch("/api/accept-invite", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token: params.token, password }),
      });
    } catch {
      setBusy(false);
      setError("generic");
      return;
    }
    setBusy(false);
    if (!response.ok) {
      const code = authErrorCode(response.status, await response.json().catch(() => null));
      setError(code === "weak_password" || code === "rate_limited" ? code : "invite");
      return;
    }
    router.push("/login");
  }

  return (
    <AuthPanel title={a.inviteTitle} lede={a.inviteLede}>
      <form onSubmit={(event) => void submit(event)}>
        <label className={labelClass} htmlFor="password">
          {t.password}
        </label>
        <input
          id="password"
          type="password"
          dir="ltr"
          autoComplete="new-password"
          minLength={8}
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          className={cn(inputClass, "mt-2")}
        />
        {error ? (
          <p role="alert" className="mt-2 text-sm text-danger">
            {error === "invite" ? a.inviteBad : t.authErrors[error]}
          </p>
        ) : null}
        <button type="submit" className={cn(btnPrimary, "mt-5 h-11 w-full")} disabled={busy}>
          {busy ? t.saving : a.inviteSubmit}
        </button>
        <p className="mt-4 text-center text-sm">
          <Link href="/login" className="text-text-muted hover:text-text">
            {a.inviteHaveLogin}
          </Link>
        </p>
      </form>
    </AuthPanel>
  );
}
