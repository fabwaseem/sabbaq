"use client";

import { OVERAGE_BLOCK_PRICE, OVERAGE_BLOCK_SIZE } from "@sabbaq/core";
import type { Copy } from "@/lib/i18n";
import { fill } from "@/lib/onboarding";
import type { BillingState } from "@/lib/types";
import { cn } from "@/lib/utils";
import { fillNodes, Ltr } from "@/lib/ltr";
import { usePrefs } from "../preferences";

/** This month's lead conversations against the plan's allowance, and any extra blocks so far. */
export function BillingUsage({ t, state }: { t: Copy; state: BillingState }) {
  const b = t.onboarding.billing;
  const { locale } = usePrefs();
  if (state.usage === undefined || !state.month) return null;
  const number = (value: number) => value.toLocaleString(locale === "ar" ? "ar-AE" : "en-US");
  const used = state.usage;
  const cap = state.cap ?? null;
  const blocks = state.overageBlocks ?? 0;
  const percent = cap ? Math.min(100, Math.round((used / cap) * 100)) : 0;
  const monthName = new Date(`${state.month}-15T12:00:00Z`).toLocaleDateString(locale === "ar" ? "ar-AE" : "en-GB", { month: "long", year: "numeric" });
  const trial = state.status === "trialing";

  return (
    <section className="rounded-lg border border-border bg-surface p-5 text-sm" aria-label={b.usageTitle}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-[15px] font-semibold">{b.usageTitle}</h2>
        <span className="text-text-muted">{monthName}</span>
      </div>
      <p className="mt-2 text-[22px] font-semibold tabular-nums">
        {cap === null ? fill(b.usageUncapped, { used: number(used) }) : fill(b.usageOf, { used: number(used), cap: number(cap) })}
      </p>
      {cap !== null ? (
        <div
          className="mt-2 h-2 overflow-hidden rounded-full bg-surface-sunken"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={cap}
          aria-valuenow={Math.min(used, cap)}
          aria-label={b.usageTitle}
        >
          <div className={cn("h-full rounded-full", percent >= 100 ? "bg-danger" : percent >= 80 ? "bg-accent" : "bg-success")} style={{ width: `${percent}%` }} />
        </div>
      ) : null}
      <p className="mt-2 text-text-muted">{b.usageHint}</p>
      {blocks > 0 && !trial ? (
        <p className="mt-2 font-medium" role="status">
          {fillNodes(blocks === 1 ? b.overageOne : b.overageMany, {
            blocks: number(blocks),
            size: number(OVERAGE_BLOCK_SIZE),
            aed: <Ltr>{number(blocks * OVERAGE_BLOCK_PRICE.aed)}</Ltr>,
            usd: <Ltr>{(Math.round(blocks * OVERAGE_BLOCK_PRICE.usd * 100) / 100).toFixed(2)}</Ltr>,
          })}
        </p>
      ) : null}
      {trial && cap !== null && used >= cap ? (
        <p className="mt-2 font-medium text-danger" role="status">
          {b.trialCapReached}
        </p>
      ) : null}
    </section>
  );
}
