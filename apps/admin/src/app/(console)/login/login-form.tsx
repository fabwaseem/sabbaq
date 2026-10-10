"use client";

import { useState, useTransition } from "react";
import { signInAdmin } from "@/app/(console)/login/actions";
import { Button } from "@/components/ui/button";

export function LoginForm() {
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  return (
    <form
      className="flex w-full max-w-sm flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        setError("");
        start(async () => {
          const result = await signInAdmin(String(data.get("email") ?? ""), String(data.get("password") ?? ""));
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
      {error ? (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      <Button type="submit" disabled={pending}>
        {pending ? "Signing in" : "Sign in"}
      </Button>
    </form>
  );
}
