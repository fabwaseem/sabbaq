"use client";

import Link from "next/link";
import { useState } from "react";
import { AlertTriangle, Check, X } from "lucide-react";
import type { GoLiveRow, OnboardingView } from "@sabbaq/core";
import type { Copy } from "@/lib/i18n";
import { fill, goLiveFixHref, pluralLine, stepHref } from "@/lib/onboarding";
import type { GoLiveState, Settings } from "@/lib/types";
import { usePoll } from "@/lib/use-poll";
import { cn } from "@/lib/utils";
import type { FieldError } from "./onboarding-profile";
import { deskJson } from "./onboarding-request";
import { btnPrimary, btnSecondary } from "../ui";

export function GoLiveStep({ t, onStarted }: { t: Copy; onStarted: (view: OnboardingView) => void }) {
  const o = t.onboarding;
  const g = o.golive;
  const polled = usePoll<GoLiveState>("/api/desk/onboarding/golive", 15000);
  const [fresh, setFresh] = useState<{ at: number; state: GoLiveState } | null>(null);
  const [busy, setBusy] = useState<"shadow" | "live" | null>(null);
  const [error, setError] = useState<FieldError | null>(null);
  const state = fresh && fresh.at >= polled.fetchedAt ? fresh.state : polled.data;

  async function refresh() {
    const result = await deskJson<GoLiveState>("/api/desk/onboarding/golive", "GET");
    if (result.ok) setFresh({ at: Date.now(), state: result.data });
  }

  async function startShadow() {
    if (busy) return;
    setBusy("shadow");
    setError(null);
    const result = await deskJson<OnboardingView>("/api/desk/onboarding/golive/complete", "POST");
    if (result.ok) onStarted(result.data);
    else setError(result.error);
    await refresh();
    setBusy(null);
  }

  async function goLive() {
    if (busy) return;
    setBusy("live");
    setError(null);
    const result = await deskJson<Settings>("/api/desk/settings", "PUT", { shadowMode: false });
    if (!result.ok) setError(result.error);
    await refresh();
    setBusy(null);
  }

  if (!state) {
    return (
      <section className="rounded-lg border border-border bg-surface p-5" aria-busy={!polled.error}>
        {polled.error ? (
          <p role="alert" className="text-sm text-danger">
            {g.loadFailed}
          </p>
        ) : (
          <div className="h-24 animate-pulse rounded bg-surface-sunken" />
        )}
      </section>
    );
  }

  const started = state.completedAt !== null;
  const live = !state.shadowMode;
  const liveMissing = state.live.rows.filter((row) => !row.ok).map((row) => g.checks[row.check]);
  const billingNote =
    state.billing?.status === "trialing"
      ? fill(g.trialLeft, { days: state.billing.trialDaysLeft ?? 0 })
      : state.billing?.status === "canceled" && state.billing.plan === "trial"
        ? g.trialEnded
        : state.shadowForced
          ? g.forced
          : null;
  const errorText = error
    ? error.missing?.length
      ? `${o.errors[error.code]} ${fill(g.blockedBy, { items: error.missing.map((check) => g.checks[check]).join(", ") })}`
      : fill(o.errors[error.code], { limit: error.limit ?? 5 })
    : null;

  return (
    <div className="flex flex-col gap-4">
      <ChecklistCard title={g.shadowTitle} hint={g.shadowHint} rows={state.shadow.rows} t={t}>
        {started ? (
          <p role="status" className="flex items-center gap-2 text-sm text-success">
            <Check className="h-4 w-4" strokeWidth={2} />
            {live ? g.liveRunning : g.shadowRunning}
          </p>
        ) : (
          <button
            type="button"
            className={btnPrimary}
            disabled={busy !== null || !state.shadow.ready}
            aria-busy={busy === "shadow"}
            onClick={() => void startShadow()}
          >
            {busy === "shadow" ? g.starting : g.startShadow}
          </button>
        )}
      </ChecklistCard>

      <ChecklistCard title={g.liveTitle} hint={g.liveHint} rows={state.live.rows} t={t}>
        {live ? null : (
          <div className="flex flex-col items-start gap-2">
            <button
              type="button"
              className={btnSecondary}
              disabled={busy !== null || !started || !state.live.ready}
              aria-busy={busy === "live"}
              onClick={() => void goLive()}
            >
              {busy === "live" ? g.goingLive : g.goLive}
            </button>
            {liveMissing.length ? <p className="text-[12.5px] text-text-muted">{fill(g.blockedBy, { items: liveMissing.join(", ") })}</p> : null}
          </div>
        )}
        {billingNote ? <p className="mt-2 text-[12.5px] text-text-muted">{billingNote}</p> : null}
      </ChecklistCard>

      {state.warnings.length ? (
        <section className="rounded-lg border border-border bg-surface p-5">
          <h2 className="text-[15px] font-semibold">{g.warningsTitle}</h2>
          <ul className="mt-2 flex flex-col divide-y divide-border">
            {state.warnings.map((item) => (
              <li key={item.warning} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                <span className="flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-warning" strokeWidth={1.75} />
                  {item.warning === "missing_permits"
                    ? pluralLine(item.count ?? 0, g.warnings.missing_permits_one, g.warnings.missing_permits)
                    : fill(g.warnings[item.warning], { count: item.count ?? 0 })}
                </span>
                <Link href={stepHref(item.step)} className="shrink-0 font-medium hover:underline">
                  {g.fix}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {errorText ? (
        <p role="alert" className="text-sm text-danger">
          {errorText}
        </p>
      ) : null}
    </div>
  );
}

function ChecklistCard({ title, hint, rows, t, children }: { title: string; hint: string; rows: GoLiveRow[]; t: Copy; children: React.ReactNode }) {
  const g = t.onboarding.golive;
  return (
    <section className="rounded-lg border border-border bg-surface p-5">
      <h2 className="text-[15px] font-semibold">{title}</h2>
      <p className="mt-1 text-sm text-text-muted">{hint}</p>
      <ul className="mt-3 flex flex-col divide-y divide-border">
        {rows.map((row) => {
          const href = row.ok ? null : goLiveFixHref(row);
          return (
            <li key={row.check} className="flex items-center justify-between gap-3 py-2.5 text-sm">
              <span className="flex items-center gap-2">
                {row.ok ? (
                  <Check className="h-4 w-4 shrink-0 text-success" strokeWidth={2} aria-label={g.ready} />
                ) : (
                  <X className="h-4 w-4 shrink-0 text-danger" strokeWidth={2} aria-label={g.missing} />
                )}
                <span className={cn(!row.ok && "font-medium")}>{g.checks[row.check]}</span>
              </span>
              {href ? (
                <Link href={href} className="shrink-0 font-medium hover:underline">
                  {g.fix}
                </Link>
              ) : null}
            </li>
          );
        })}
      </ul>
      <div className="mt-4">{children}</div>
    </section>
  );
}
