"use client";

import { useState, useTransition } from "react";
import { confirmAdminTotp, setupAdminTotp, signInAdmin } from "@/app/(auth)/login/actions";
import { Button } from "@/components/ui/button";
import { alertText, inputClass, labelClass } from "@/components/ui";
import { cn } from "@/lib/utils";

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
      className="flex w-full flex-col gap-4"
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
      <label className={cn(labelClass, "mt-2")} htmlFor="email">
        Email
        <input id="email" name="email" type="email" autoComplete="username" required className={cn(inputClass, "mt-1")} />
      </label>
      <label className={labelClass} htmlFor="password">
        Password
        <input id="password" name="password" type="password" autoComplete="current-password" required className={cn(inputClass, "mt-1")} />
      </label>
      {step !== "codes" ? (
        <label className={labelClass} htmlFor="code">
          Authenticator code
          <input id="code" name="code" inputMode="numeric" autoComplete="one-time-code" className={cn(inputClass, "mt-1")} placeholder="Only after enrolment" />
        </label>
      ) : (
        <label className={labelClass} htmlFor="recovery">
          Recovery code
          <input id="recovery" name="code" autoComplete="one-time-code" required className={cn(inputClass, "mt-1")} />
        </label>
      )}
      {step === "enroll" ? (
        <div className="flex flex-col gap-2 rounded-md border border-border bg-surface-sunken p-3 text-sm">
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
        <div className="flex flex-col gap-2 rounded-md border border-border bg-surface-sunken p-3 text-sm">
          <p>Save these recovery codes. They are shown once.</p>
          <ul className="font-mono text-xs">
            {codes.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {error ? (
        <p className={alertText} role="alert">
          {error}
        </p>
      ) : null}
      <Button type="submit" disabled={pending} className="mt-2 w-full">
        {pending ? "Checking" : step === "enroll" ? "Confirm code" : "Sign in"}
      </Button>
    </form>
  );
}
