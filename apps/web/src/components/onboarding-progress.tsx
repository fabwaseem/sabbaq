"use client";

import Link from "next/link";
import type { OnboardingStep, OnboardingView } from "@sabbaq/core";
import { WIZARD_STEPS, stepHref } from "@/lib/onboarding";
import type { Copy } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/** Seven segments. Every step stays reachable so the owner can jump back without losing later data. */
export function OnboardingProgress({ view, active, t }: { view: OnboardingView | null; active: OnboardingStep; t: Copy }) {
  const status = new Map(view?.checklist.map((item) => [item.step, item.status]) ?? []);
  return (
    <nav aria-label={t.onboarding.progress}>
      <ol className="grid grid-cols-7 gap-1.5">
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
                className="group block rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <span
                  className={cn(
                    "block h-1.5 rounded-full transition-colors duration-fast",
                    state === "done" && "bg-accent",
                    state === "skipped" && "bg-border-strong",
                    state === "open" && (current ? "bg-text" : "bg-surface-sunken group-hover:bg-border"),
                    current && state !== "open" && "ring-2 ring-text ring-offset-1 ring-offset-bg",
                  )}
                />
                <span
                  className={cn(
                    "mt-1.5 hidden truncate text-[11.5px] sm:block",
                    current ? "font-semibold text-text" : "text-text-muted group-hover:text-text",
                    state === "skipped" && !current && "line-through decoration-text-subtle",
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
