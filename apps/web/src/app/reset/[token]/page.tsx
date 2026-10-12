"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { AuthPanel } from "@/components/auth/auth-panel";
import { PasswordField } from "@/components/auth/password-field";
import { usePrefs } from "@/components/preferences";
import { btnPrimary } from "@/components/ui";
import { authErrorCode } from "@/lib/account";
import { copy } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export default function ResetPasswordPage() {
  const params = useParams<{ token: string }>();
  const router = useRouter();
  const { locale } = usePrefs();
  const t = copy(locale);
  const a = t.account;
  const [password, setPassword] = useState("");
  const [error, setError] = useState<"weak_password" | "rate_limited" | "invalid_token" | "generic" | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    let response: Response;
    try {
      response = await fetch("/api/reset", {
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
      setError(code === "weak_password" || code === "rate_limited" ? code : "invalid_token");
      return;
    }
    router.push("/login");
  }

  return (
    <AuthPanel title={a.resetTitle} lede={a.resetLede}>
      <form onSubmit={(event) => void submit(event)} className="space-y-3">
        <PasswordField
          id="password"
          label={a.newPassword}
          value={password}
          onChange={setPassword}
          autoComplete="new-password"
          minLength={8}
          error={error ? t.authErrors[error] : undefined}
        />
        <button type="submit" className={cn(btnPrimary, "h-10 w-full")} disabled={busy} aria-busy={busy}>
          {busy ? t.saving : a.resetSubmit}
        </button>
        <p className="text-center text-[13px]">
          <Link href="/login" className="text-text-muted hover:text-text">
            {a.backToSignIn}
          </Link>
        </p>
      </form>
    </AuthPanel>
  );
}
