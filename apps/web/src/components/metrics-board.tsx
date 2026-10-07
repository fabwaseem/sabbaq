"use client";

import { useEffect, useState } from "react";
import { deskSend, usePoll } from "@/lib/use-poll";
import { copy, statusText } from "@/lib/i18n";
import { formatSpeed } from "@/lib/sla";
import { formatMoney } from "@/lib/utils";
import { usePrefs } from "./preferences";
import { inputClass, labelClass } from "./ui";

interface Metrics {
  before: {
    medianMinutes: number;
    unansweredPct: number;
    slowPct: number;
    leadsPerMonth: number;
    costPerLeadAed: number;
    leakageAed: number;
  };
  after: {
    leads: number;
    medianFirstReplyMs: number | null;
    noReplyPct: number;
    slowPct: number;
    answeredUnderFiveMinPct: number;
    viewingsBooked: number;
    byStatus: Record<string, number>;
    leakageAed: number;
  };
  recoveredAed: number;
}

const STATUS_RANK = ["new", "qualifying", "qualified", "handed_off", "viewing_booked", "lost"];

export function MetricsBoard() {
  const { locale } = usePrefs();
  const t = copy(locale);
  const { data } = usePoll<Metrics>("/api/desk/metrics", 2000);
  const [form, setForm] = useState<Metrics["before"] | null>(null);

  useEffect(() => {
    if (data && !form) setForm(data.before);
  }, [data, form]);

  async function save(next: Metrics["before"]) {
    setForm(next);
    await deskSend("/api/desk/settings", "PUT", {
      beforeMedianMinutes: next.medianMinutes,
      beforeUnansweredPct: next.unansweredPct,
      beforeSlowPct: next.slowPct,
      beforeLeadsPerMonth: next.leadsPerMonth,
      beforeCostPerLeadAed: next.costPerLeadAed,
    });
  }

  if (!data || !form) {
    return (
      <div className="h-full p-6" aria-busy="true">
        <div className="h-8 w-64 animate-pulse rounded bg-surface-sunken" />
        <p className="sb-label mt-4">{t.loading}</p>
      </div>
    );
  }

  const afterMedian = data.after.medianFirstReplyMs == null ? "—" : formatSpeed(data.after.medianFirstReplyMs, locale);
  const maxBar = Math.max(form.medianMinutes, 5, data.after.medianFirstReplyMs ? data.after.medianFirstReplyMs / 60000 : 0.2);

  return (
    <div className="h-full overflow-auto p-5 sm:p-6">
      <article className="overflow-hidden rounded-lg border border-border bg-surface">
        <header className="flex items-start justify-between gap-4 border-b border-border px-6 py-5">
          <div>
            <h1 className="text-[32px] font-semibold tracking-tight">{t.leakTitle}</h1>
            <p className="text-sm text-text-muted">{t.leakageHelp}</p>
          </div>
          <span className="sb-chip rounded-md bg-accent px-2 py-1 font-mono text-[11px] font-semibold tracking-wide text-accent-fg">{t.liveComparison}</span>
        </header>
        <div className="bg-inverse px-6 py-4 text-lg text-inverse-fg">
          {t.sameEnquiries} <b className="font-mono text-sb-signal tabular-nums">{afterMedian}</b> {t.insteadOf}{" "}
          <b className="font-mono text-sb-signal tabular-nums">
            {form.medianMinutes} {t.min}
          </b>
          . {t.unansweredFrom} <b className="font-mono text-sb-signal tabular-nums">{form.unansweredPct}%</b> {t.to}{" "}
          <b className="font-mono text-sb-signal tabular-nums">{data.after.noReplyPct.toFixed(0)}%</b>.
        </div>
        <div className="grid gap-3 p-6 md:grid-cols-4">
          <Kpi label={t.medianBefore} value={`${form.medianMinutes} ${t.min}`} tone="danger" />
          <Kpi label={t.medianAfter} value={afterMedian} tone="signal" />
          <Kpi label={t.noReplyBefore} value={`${form.unansweredPct}%`} tone="danger" />
          <Kpi label={t.noReplyAfter} value={`${data.after.noReplyPct.toFixed(0)}%`} tone="ok" />
          <Kpi label={t.underFive} value={`${data.after.answeredUnderFiveMinPct.toFixed(0)}%`} tone="ok" />
          <Kpi label={t.viewingsBooked} value={String(data.after.viewingsBooked)} />
          <Kpi label={t.leadsInDesk} value={String(data.after.leads)} />
          <Kpi label={t.recovered} value={formatMoney(data.recoveredAed)} tone="signal" />
        </div>
        <div className="grid gap-8 px-6 pb-6 lg:grid-cols-2">
          <div>
            <h2 className="border-b border-border pb-1 font-semibold">{t.howYouCompare}</h2>
            <Bar label={t.target} detail={`5 ${t.min}`} width={(5 / maxBar) * 100} tone="ok" />
            <Bar label={t.thisDesk} detail={afterMedian} width={((data.after.medianFirstReplyMs ?? 0) / 60000 / maxBar) * 100} tone="signal" />
            <Bar label={t.before} detail={`${form.medianMinutes} ${t.min}`} width={(form.medianMinutes / maxBar) * 100} tone="ink" />
            <h2 className="mt-4 border-b border-border pb-1 font-semibold">{t.byStatus}</h2>
            <ul className="mt-2 text-sm">
              {Object.entries(data.after.byStatus)
                .sort(([a], [b]) => rank(a) - rank(b))
                .map(([status, count]) => (
                  <li key={status} className="flex justify-between border-b border-border py-1">
                    <span>{statusText(status, locale)}</span>
                    <b className="font-mono tabular-nums">{count}</b>
                  </li>
                ))}
              {Object.keys(data.after.byStatus).length === 0 ? <li className="text-text-muted">{t.noLeads}</li> : null}
            </ul>
          </div>
          <div>
            <h2 className="border-b border-border pb-1 font-semibold">{t.leakage}</h2>
            <Field label={t.portalLeads} value={form.leadsPerMonth} onChange={(value) => void save({ ...form, leadsPerMonth: value })} />
            <Field label={t.beforeMedian} value={form.medianMinutes} onChange={(value) => void save({ ...form, medianMinutes: value })} />
            <Field label={t.noReplyShare} value={form.unansweredPct} onChange={(value) => void save({ ...form, unansweredPct: value })} />
            <Field label={t.slowShare} value={form.slowPct} onChange={(value) => void save({ ...form, slowPct: value })} />
            <Field label={t.costPerLead} value={form.costPerLeadAed} onChange={(value) => void save({ ...form, costPerLeadAed: value })} />
            <div className="mt-4 flex items-end justify-between">
              <span className="text-sm">{t.beforeRisk}</span>
              <b className="font-mono text-2xl text-danger tabular-nums">{formatMoney(data.before.leakageAed)}</b>
            </div>
            <div className="mt-2 flex items-end justify-between">
              <span className="text-sm">{t.afterRisk}</span>
              <b className="font-mono text-2xl text-success tabular-nums">{formatMoney(data.after.leakageAed)}</b>
            </div>
          </div>
        </div>
      </article>
    </div>
  );
}

function rank(status: string): number {
  const index = STATUS_RANK.indexOf(status);
  return index === -1 ? STATUS_RANK.length : index;
}

function Kpi({ label, value, tone }: { label: string; value: string; tone?: "danger" | "ok" | "signal" }) {
  const color = tone === "danger" ? "text-danger" : tone === "ok" ? "text-success" : tone === "signal" ? "text-accent-text" : "text-text";
  return (
    <div className="rounded-lg border border-border bg-bg p-3">
      <div className="sb-label">{label}</div>
      <div className={`mt-1 font-mono text-2xl font-semibold tabular-nums ${color}`}>{value}</div>
    </div>
  );
}

function Bar({ label, detail, width, tone }: { label: string; detail: string; width: number; tone: "ok" | "signal" | "ink" }) {
  const color = tone === "ok" ? "bg-chart-4" : tone === "signal" ? "bg-chart-1" : "bg-chart-2";
  return (
    <div className="mt-3">
      <div className="flex justify-between font-mono text-[11px] text-text-muted">
        <span>{label}</span>
        <span className="tabular-nums">{detail}</span>
      </div>
      <div className="mt-1 h-2 overflow-hidden rounded-full bg-surface-sunken">
        <div className={`h-full rounded-full ${color}`} style={{ width: `${Math.max(2, Math.min(100, width))}%` }} />
      </div>
    </div>
  );
}

function Field({ label, value, onChange }: { label: string; value: number; onChange: (value: number) => void }) {
  return (
    <label className={`${labelClass} mt-3`}>
      {label}
      <input className={`${inputClass} mt-1 font-mono tabular-nums`} type="number" value={value} onChange={(event) => onChange(Number(event.target.value))} />
    </label>
  );
}
