"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AuthPanel } from "@/components/auth/auth-panel";
import { GoogleSignIn, OrDivider } from "@/components/auth/google-button";
import { PasswordField } from "@/components/auth/password-field";
import { usePrefs } from "@/components/preferences";
import { btnPrimary } from "@/components/ui";
import { authErrorCode } from "@/lib/account";
import { copy } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export function AcceptInviteForm({ token, google }: { token: string; google: boolean }) {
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
        body: JSON.stringify({ token, password }),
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
    const payload = (await response.json().catch(() => null)) as { next?: unknown } | null;
    router.push(typeof payload?.next === "string" && payload.next.startsWith("/") ? payload.next : "/");
  }

  return (
    <AuthPanel title={a.inviteTitle} lede={a.inviteLede}>
      {google ? (
        <>
          <GoogleSignIn invite={token} />
          <OrDivider />
        </>
      ) : null}
      <form onSubmit={(event) => void submit(event)} className="space-y-3">
        <PasswordField
          id="password"
          label={t.password}
          value={password}
          onChange={setPassword}
          autoComplete="new-password"
          minLength={8}
          hint={t.passwordHint}
          error={error ? (error === "invite" ? a.inviteBad : t.authErrors[error]) : undefined}
        />
        <button type="submit" className={cn(btnPrimary, "h-10 w-full")} disabled={busy} aria-busy={busy}>
          {busy ? t.saving : a.inviteSubmit}
        </button>
        <p className="text-center text-[13px]">
          <Link href="/login" className="text-text-muted hover:text-text">
            {a.inviteHaveLogin}
          </Link>
        </p>
      </form>
    </AuthPanel>
  );
}
