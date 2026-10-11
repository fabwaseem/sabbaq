"use client";

import Link from "next/link";
import { Check } from "lucide-react";
import type { OnboardingStep, OnboardingView } from "@sabbaq/core";
import { WIZARD_STEPS, stepHref } from "@/lib/onboarding";
import type { Copy } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/** Numbered steps. Every step stays reachable so the owner can jump back without losing later data. */
export function OnboardingProgress({ view, active, t }: { view: OnboardingView | null; active: OnboardingStep; t: Copy }) {
  const status = new Map(view?.checklist.map((item) => [item.step, item.status]) ?? []);
  return (
    <nav aria-label={t.onboarding.progress}>
      <ol className="grid grid-cols-7 gap-1">
        {WIZARD_STEPS.map((step, index) => {
          const state = status.get(step) ?? "open";
          const current = step === active;
          const label = t.onboarding.steps[step];
          const suffix = state === "done" ? t.onboarding.done : state === "skipped" ? t.onboarding.skipped : t.onboarding.todo;
          return (
            <li key={step} className="min-w-0">
              <Link
                href={stepHref(step)}
                aria-current={current ? "step" : undefined}
                aria-label={`${index + 1}. ${label} · ${suffix}`}
                className="group flex flex-col items-center gap-1 rounded focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
              >
                <span
                  className={cn(
                    "flex h-7 w-7 items-center justify-center rounded-full text-[12px] font-semibold tabular-nums",
                    state === "done" && "bg-accent text-accent-fg",
                    state === "skipped" && "bg-surface-sunken text-text-muted line-through",
                    state === "open" && (current ? "bg-text text-bg" : "bg-surface-sunken text-text-muted group-hover:text-text"),
                    current && state !== "open" && "ring-2 ring-text ring-offset-2 ring-offset-bg",
                  )}
                >
                  {state === "done" ? <Check className="h-3.5 w-3.5" strokeWidth={2.5} aria-hidden="true" /> : index + 1}
                </span>
                <span
                  className={cn(
                    "hidden w-full truncate text-center text-[11px] sm:block",
                    current ? "font-semibold text-text" : "text-text-muted group-hover:text-text",
                  )}
                >
                  {label}
                </span>
              </Link>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
