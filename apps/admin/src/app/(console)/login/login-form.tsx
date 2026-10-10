"use client";

import { useState, useTransition } from "react";
import { confirmAdminTotp, setupAdminTotp, signInAdmin } from "@/app/(console)/login/actions";
import { Button } from "@/components/ui/button";

type Step = "sign-in" | "enroll" | "codes";

export function LoginForm() {
  const [error, setError] = useState("");
  const [step, setStep] = useState<Step>("sign-in");
  const [otpauthUrl, setOtpauthUrl] = useState("");
  const [secret, setSecret] = useState("");
  const [codes, setCodes] = useState<string[]>([]);
  const [pending, start] = useTransition();

  function credentials(form: HTMLFormElement) {
    const data = new FormData(form);
    return {
      email: String(data.get("email") ?? ""),
      password: String(data.get("password") ?? ""),
      code: String(data.get("code") ?? ""),
    };
  }

  return (
    <form
      className="flex w-full max-w-sm flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const { email, password, code } = credentials(form);
        setError("");
        start(async () => {
          if (step === "enroll") {
            const confirmed = await confirmAdminTotp(email, password, code);
            if ("error" in confirmed) {
              setError(confirmed.error);
              return;
            }
            setCodes(confirmed.recoveryCodes);
            setSecret("");
            setStep("codes");
            return;
          }
          const result = await signInAdmin(email, password, code);
          if (result?.error === "totp_required") {
            const setup = await setupAdminTotp(email, password);
            if ("error" in setup) {
              setError(setup.error);
              return;
            }
            setOtpauthUrl(setup.otpauthUrl);
            setSecret(setup.secret);
            setStep("enroll");
            return;
          }
          if (result?.error) setError(result.error);
        });
      }}
    >
      <label className="flex flex-col gap-1.5 text-sm">
        Email
        <input name="email" type="email" autoComplete="username" required className="h-9 rounded-md border border-input bg-card px-3" />
      </label>
      <label className="flex flex-col gap-1.5 text-sm">
        Password
        <input name="password" type="password" autoComplete="current-password" required className="h-9 rounded-md border border-input bg-card px-3" />
      </label>
      {step !== "codes" ? (
        <label className="flex flex-col gap-1.5 text-sm">
          Authenticator code
          <input name="code" inputMode="numeric" autoComplete="one-time-code" className="h-9 rounded-md border border-input bg-card px-3" placeholder="Only after enrolment" />
        </label>
      ) : (
        <label className="flex flex-col gap-1.5 text-sm">
          Recovery code
          <input name="code" autoComplete="one-time-code" required className="h-9 rounded-md border border-input bg-card px-3" />
        </label>
      )}
      {step === "enroll" ? (
        <div className="flex flex-col gap-2 rounded-md border border-border bg-card p-3 text-sm">
          <p>Add this account in your authenticator, then enter the 6-digit code.</p>
          <p className="break-all font-mono text-xs" dir="ltr">
            {otpauthUrl}
          </p>
          <p className="break-all font-mono text-xs" dir="ltr">
            {secret}
          </p>
        </div>
      ) : null}
      {step === "codes" ? (
        <div className="flex flex-col gap-2 rounded-md border border-border bg-card p-3 text-sm">
          <p>Save these recovery codes. They are shown once.</p>
          <ul className="font-mono text-xs">
            {codes.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {error ? (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      <Button type="submit" disabled={pending}>
        {pending ? "Checking" : step === "enroll" ? "Confirm code" : "Sign in"}
      </Button>
    </form>
  );
}
