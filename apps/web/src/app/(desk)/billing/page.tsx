"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { canPerform } from "@sabbaq/core";
import { BillingPlans } from "@/components/billing/billing-plans";
import { BillingUsage } from "@/components/billing/billing-usage";
import { BillingPortalButton, BillingStatus } from "@/components/onboarding/onboarding-billing";
import { usePrefs } from "@/components/preferences";
import { useProductMode } from "@/components/product-mode";
import { copy } from "@/lib/i18n";
import { btnSecondary } from "@/components/ui";
import { fill, stepHref } from "@/lib/onboarding";
import { cn } from "@/lib/utils";
import type { BillingState } from "@/lib/types";
import { usePoll } from "@/lib/use-poll";

const SLOW_CONFIRM_MS = 120_000;

interface DeskSession {
  superadmin: boolean;
  role?: string;
}

export default function BillingPage() {
  const product = useProductMode();
  const { locale } = usePrefs();
  const t = copy(locale);
  const b = t.onboarding.billing;
  const [returned, setReturned] = useState(false);
  const [slow, setSlow] = useState(false);
  const session = usePoll<DeskSession>(product ? "/api/desk/session" : null, 30000);
  const billing = usePoll<BillingState>(product ? "/api/desk/billing" : null, returned ? 4000 : 60000);
  const state = billing.data;
  const confirmed = state?.status === "active";

  useEffect(() => {
    setReturned(new URLSearchParams(window.location.search).get("checkout") === "return");
  }, []);

  useEffect(() => {
    if (!returned || confirmed) return;
    const timer = window.setTimeout(() => setSlow(true), SLOW_CONFIRM_MS);
    return () => window.clearTimeout(timer);
  }, [returned, confirmed]);

  if (!product) return <p className="p-6 text-sm text-text-muted">{b.paidSoon}</p>;
  if (session.data && !canPerform(session.data, "inbox")) return null;

  return (
    <div className="h-full overflow-auto p-5 sm:p-6">
      <h1 className="text-[28px] font-semibold tracking-tight">{b.pageTitle}</h1>
      <p className="mt-1 max-w-xl text-sm text-text-muted">{b.pageLede}</p>
      <div className="mt-5 flex max-w-4xl flex-col gap-5">
        {returned ? (
          <p
            role="status"
            aria-live="polite"
            className={confirmed ? "rounded-md bg-success-tint px-4 py-3 text-sm" : "rounded-md bg-accent-tint px-4 py-3 text-sm"}
          >
            {confirmed ? fill(b.confirmed, { plan: b.plans[(state?.plan ?? "trial") as keyof typeof b.plans] ?? state?.plan ?? "" }) : slow ? b.awaitingSlow : b.awaiting}
          </p>
        ) : null}
        {state ? (
          <>
            {state.status === null ? (
              <section className="rounded-lg border border-dashed border-border-strong bg-surface p-5 text-sm">
                <h2 className="text-[15px] font-semibold">{b.noPlanTitle}</h2>
                <p className="mt-1 max-w-2xl text-text-muted">{b.noPlanBody}</p>
                {canPerform(session.data ?? {}, "billing") ? (
                  <Link href={stepHref("billing")} className={cn(btnSecondary, "mt-3")}>
                    {b.noPlanAction}
                  </Link>
                ) : null}
              </section>
            ) : (
              <BillingStatus t={t} state={state} />
            )}
            {state.portal ? <BillingPortalButton t={t} allowed={canPerform(session.data ?? {}, "billing")} /> : null}
            <BillingUsage t={t} state={state} />
            <BillingPlans t={t} state={state} allowed={canPerform(session.data ?? {}, "billing")} />
            {state.guaranteeEmail && state.plan !== "enterprise" ? (
              <section className="rounded-lg border border-border bg-surface p-5 text-sm">
                <h2 className="text-[15px] font-semibold">{b.guaranteeTitle}</h2>
                <p className="mt-2 max-w-2xl text-text-muted">
                  {b.guaranteeBody.split("{email}")[0]}
                  <a href={`mailto:${state.guaranteeEmail}`} className="font-medium text-text underline underline-offset-2">
                    <bdi dir="ltr">{state.guaranteeEmail}</bdi>
                  </a>
                  {b.guaranteeBody.split("{email}")[1] ?? ""}
                </p>
              </section>
            ) : null}
          </>
        ) : billing.error ? (
          <p role="alert" className="text-sm text-danger">
            {b.loadFailed}
          </p>
        ) : (
          <div className="h-40 animate-pulse rounded-lg bg-surface-sunken" aria-busy />
        )}
      </div>
    </div>
  );
}
