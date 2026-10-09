"use client";

import { useState } from "react";
import { Check } from "lucide-react";
import type { OnboardingView } from "@sabbaq/core";
import type { Copy } from "@/lib/i18n";
import { fill } from "@/lib/onboarding";
import type { BillingState } from "@/lib/types";
import { usePoll } from "@/lib/use-poll";
import { cn } from "@/lib/utils";
import { BillingPlans } from "./billing-plans";
import type { FieldError } from "./onboarding-profile";
import { deskJson } from "./onboarding-request";
import { usePrefs } from "./preferences";
import { btnPrimary, btnSecondary } from "./ui";

/** The wizard's plan step: start the cardless shadow trial, or see where the trial stands. */
export function BillingStep({ t, allowed, onStarted }: { t: Copy; allowed: boolean; onStarted: (view: OnboardingView) => void }) {
  const b = t.onboarding.billing;
  const polled = usePoll<BillingState>("/api/desk/billing", 60000);
  const [local, setLocal] = useState<BillingState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<FieldError | null>(null);
  const [showPlans, setShowPlans] = useState(false);
  const state = local ?? polled.data;

  async function start() {
    if (busy || !allowed) return;
    setBusy(true);
    setError(null);
    const result = await deskJson<BillingState & { onboarding: OnboardingView }>("/api/desk/billing/trial", "POST");
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    const { onboarding, ...billing } = result.data;
    setLocal(billing);
    onStarted(onboarding);
  }

  if (!state) {
    return (
      <section className="rounded-lg border border-border bg-surface p-5" aria-busy={!polled.error}>
        {polled.error ? (
          <p role="alert" className="text-sm text-danger">{b.loadFailed}</p>
        ) : (
          <div className="h-32 animate-pulse rounded bg-surface-sunken" />
        )}
      </section>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {state.status === null ? (
        <section className="rounded-lg border border-border bg-surface p-5">
          <h2 className="text-[15px] font-semibold">{b.trialTitle}</h2>
          <ul className="mt-3 flex flex-col gap-2 text-sm">
            {b.trialPoints.map((point) => (
              <li key={point} className="flex items-start gap-2">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-success" strokeWidth={2} />
                <span>{point}</span>
              </li>
            ))}
          </ul>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button type="button" className={btnPrimary} disabled={busy || !allowed} aria-busy={busy} onClick={() => void start()}>
              {busy ? b.starting : b.startTrial}
            </button>
            {!allowed ? <span className="text-[12.5px] text-text-muted">{b.ownerOnly}</span> : null}
          </div>
        </section>
      ) : (
        <BillingStatus t={t} state={state} />
      )}
      {error ? (
        <p role="alert" className="text-sm text-danger">{t.onboarding.errors[error.code]}</p>
      ) : null}
      {state.checkoutEnabled && state.status !== "active" ? (
        showPlans ? (
          <BillingPlans t={t} state={state} allowed={allowed} />
        ) : (
          <button type="button" className={cn(btnSecondary, "self-start")} onClick={() => setShowPlans(true)}>
            {b.payNow}
          </button>
        )
      ) : null}
    </div>
  );
}

/** Where the plan stands: trial days left, trial ended, or the paid plan. */
export function BillingStatus({ t, state }: { t: Copy; state: BillingState }) {
  const b = t.onboarding.billing;
  const { locale } = usePrefs();
  const date = (value: string | null) =>
    value ? new Date(value).toLocaleDateString(locale === "ar" ? "ar-AE" : "en-GB", { day: "numeric", month: "long", year: "numeric" }) : "";
  if (state.status === null) return null;
  return (
    <section className="rounded-lg border border-border bg-surface p-5 text-sm" role="status">
      {state.status === "trialing" ? (
        <p className="font-medium">{fill(b.running, { days: state.trialDaysLeft ?? 0, date: date(state.trialEndsAt) })}</p>
      ) : state.status === "canceled" && state.plan === "trial" ? (
        <p className="font-medium text-danger">{fill(b.ended, { date: date(state.trialEndsAt) })}</p>
      ) : (
        <p className="font-medium">{fill(b.active, { plan: b.plans[(state.plan ?? "trial") as keyof typeof b.plans] ?? state.plan ?? "" })}</p>
      )}
      {!state.checkoutEnabled && state.status !== "active" ? <p className="mt-2 text-text-muted">{b.paidSoon}</p> : null}
    </section>
  );
}
