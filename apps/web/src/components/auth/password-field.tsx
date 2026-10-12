"use client";

import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { copy } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { usePrefs } from "../preferences";
import { inputClass, labelClass } from "../ui";

export function PasswordField({
  id,
  label,
  value,
  onChange,
  autoComplete,
  autoFocus,
  minLength,
  maxLength,
  hint,
  error,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: "current-password" | "new-password";
  autoFocus?: boolean;
  minLength?: number;
  maxLength?: number;
  hint?: string;
  error?: string;
}) {
  const { locale } = usePrefs();
  const t = copy(locale);
  const [shown, setShown] = useState(false);
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  return (
    <div>
      <label className={labelClass} htmlFor={id}>
        {label}
      </label>
      <div className="relative mt-1">
        <input
          id={id}
          type={shown ? "text" : "password"}
          dir="ltr"
          autoComplete={autoComplete}
          autoFocus={autoFocus}
          required
          minLength={minLength}
          maxLength={maxLength}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={[hintId, errorId].filter(Boolean).join(" ") || undefined}
          className={cn(inputClass, "h-10 pe-10")}
        />
        <button
          type="button"
          onClick={() => setShown((current) => !current)}
          aria-label={shown ? t.hidePassword : t.showPassword}
          aria-pressed={shown}
          className="absolute inset-y-0 inset-e-0 flex w-10 items-center justify-center text-text-muted hover:text-text"
        >
          {shown ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
        </button>
      </div>
      {hint ? (
        <p id={hintId} className="mt-1 text-xs text-text-muted">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} role="alert" className="mt-1 text-[13px] text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}
