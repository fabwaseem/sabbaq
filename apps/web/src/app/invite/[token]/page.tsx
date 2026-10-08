"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { AuthPanel } from "@/components/auth-panel";
import { btnPrimary, inputClass, labelClass } from "@/components/ui";
import { cn } from "@/lib/utils";

export default function AcceptInvitePage() {
  const params = useParams<{ token: string }>();
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const response = await fetch("/api/accept-invite", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: params.token, password }),
    });
    setBusy(false);
    if (!response.ok) {
      setError("This invite is invalid or expired.");
      return;
    }
    router.push("/login");
  }

  return (
    <AuthPanel title="You're invited" lede="Set a password to open the desk. This link works once and expires in 7 days.">
      <form onSubmit={(event) => void submit(event)}>
        <label className={labelClass} htmlFor="password">
          Password
        </label>
        <input id="password" type="password" autoComplete="new-password" minLength={8} required value={password} onChange={(event) => setPassword(event.target.value)} className={cn(inputClass, "mt-2")} />
        {error ? <p className="mt-2 text-sm text-danger">{error}</p> : null}
        <button type="submit" className={cn(btnPrimary, "mt-5 h-11 w-full")} disabled={busy}>
          {busy ? "Saving" : "Set password"}
        </button>
        <p className="mt-4 text-center text-sm">
          <Link href="/login" className="text-text-muted hover:text-text">
            Already have a password? Sign in
          </Link>
        </p>
      </form>
    </AuthPanel>
  );
}
