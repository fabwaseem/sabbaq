"use client";

import { useState } from "react";
import { Check } from "lucide-react";
import { FOUNDING_SPOTS, PAID_PLANS, PLAN_LIMITS, planPrice } from "@sabbaq/core";
import type { Copy } from "@/lib/i18n";
import { fill } from "@/lib/onboarding";
import { openPaddleCheckout } from "@/lib/paddle";
import type { BillingInterval, BillingState, CheckoutSession, PaidPlan } from "@/lib/types";
import { cn } from "@/lib/utils";
import { fillNodes, Ltr } from "@/lib/ltr";
import type { FieldError } from "./onboarding-profile";
import { deskJson } from "./onboarding-request";
import { usePrefs } from "./preferences";
import { btnPrimary, btnSecondary } from "./ui";

/**
 * The three paid plans and a month/year toggle. "Choose" asks the server for a transaction (the
 * server picks the price) and opens the Paddle overlay. Nothing here marks the workspace paid.
 */
export function BillingPlans({ t, state, allowed }: { t: Copy; state: BillingState; allowed: boolean }) {
  const b = t.onboarding.billing;
  const { locale } = usePrefs();
  const [interval, setBillingInterval] = useState<BillingInterval>("month");
  const [busy, setBusy] = useState<PaidPlan | null>(null);
  const [error, setError] = useState<FieldError | null>(null);
  const [blocked, setBlocked] = useState(false);
  const number = (value: number) => value.toLocaleString(locale === "ar" ? "ar-AE" : "en-US");
  const paying = state.status === "active" || state.status === "past_due" || state.status === "paused";

  if (!state.checkoutEnabled || !state.checkout) return <p className="text-sm text-text-muted">{b.paidSoon}</p>;
  if (state.plan === "enterprise") return <p className="text-sm text-text-muted">{b.enterpriseNote}</p>;

  async function choose(plan: PaidPlan) {
    if (busy || !allowed) return;
    setBusy(plan);
    setError(null);
    setBlocked(false);
    const result = await deskJson<CheckoutSession>("/api/desk/billing/checkout", "POST", { plan, interval });
    if (!result.ok) {
      setBusy(null);
      setError(result.error);
      return;
    }
    try {
      await openPaddleCheckout({ ...result.data, locale });
    } catch {
      setBlocked(true);
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="flex flex-col gap-4" aria-label={b.choosePlan}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-[15px] font-semibold">{b.choosePlan}</h2>
        <div role="radiogroup" aria-label={b.choosePlan} className="flex rounded-xl border border-border p-0.5 text-sm">
          {(["month", "year"] as const).map((value) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={interval === value}
              onClick={() => setBillingInterval(value)}
              className={cn("rounded px-3 py-1.5", interval === value ? "bg-surface-sunken font-medium" : "text-text-muted")}
            >
              {value === "month" ? b.monthly : b.annual}
              {value === "year" ? <span className="ms-1.5 text-[12px] text-success">{b.annualNote}</span> : null}
            </button>
          ))}
        </div>
      </div>
      {!paying && !state.founding && (state.foundingSpotsLeft ?? 0) > 0 ? (
        <p className="text-sm font-medium">
          {fill(b.foundingLeft, { left: number(state.foundingSpotsLeft ?? 0), total: number(FOUNDING_SPOTS) })}
        </p>
      ) : null}
      <div className="grid gap-3 md:grid-cols-3">
        {PAID_PLANS.map((plan) => {
          const price = planPrice(plan, interval);
          const limits = PLAN_LIMITS[plan];
          const current = paying && state.plan === plan;
          const points = [
            limits.agents === null ? b.agentsUnlimited : fill(b.agentsCap, { count: number(limits.agents) }),
            fill(limits.numbers === 1 ? b.numbersCap : b.numbersCapPlural, { count: number(limits.numbers) }),
            limits.conversations === null ? null : fill(b.conversationsCap, { count: number(limits.conversations) }),
          ].filter((point): point is string => Boolean(point));
          return (
            <article key={plan} className={cn("flex flex-col rounded-lg border bg-surface p-4", plan === "growth" ? "border-text" : "border-border")}>
              <h3 className="text-[15px] font-semibold">{b.plans[plan]}</h3>
              <p className="mt-2">
                <bdi dir="ltr" className="text-[22px] font-semibold tabular-nums">
                  ${number(price.usd)}
                </bdi>
                <span className="text-sm text-text-muted">{interval === "month" ? b.perMonth : b.perYear}</span>
              </p>
              <p className="text-[12.5px] text-text-muted">{fillNodes(b.aedAbout, { aed: <Ltr>{number(price.aed)}</Ltr> })}</p>
              <ul className="mt-3 flex flex-1 flex-col gap-1.5 text-sm">
                {points.map((point) => (
                  <li key={point} className="flex items-start gap-2">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-success" strokeWidth={2} />
                    <span>{point}</span>
                  </li>
                ))}
              </ul>
              {current ? (
                <p className="mt-4 text-sm font-medium" role="status">
                  {b.current}
                </p>
              ) : (
                <button
                  type="button"
                  className={cn(plan === "growth" ? btnPrimary : btnSecondary, "mt-4")}
                  disabled={!allowed || busy !== null || paying}
                  aria-busy={busy === plan}
                  onClick={() => void choose(plan)}
                >
                  {busy === plan ? b.opening : fill(b.choose, { plan: b.plans[plan] })}
                </button>
              )}
            </article>
          );
        })}
      </div>
      {!allowed ? <p className="text-[12.5px] text-text-muted">{b.ownerOnlyPay}</p> : null}
      {error ? (
        <p role="alert" className="text-sm text-danger">
          {t.onboarding.errors[error.code]}
        </p>
      ) : null}
      {blocked ? (
        <p role="alert" className="text-sm text-danger">
          {b.checkoutBlocked}
        </p>
      ) : null}
    </section>
  );
}
